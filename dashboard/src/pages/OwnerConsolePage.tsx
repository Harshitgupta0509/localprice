import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Inbox, LogOut, MessageSquareText, RefreshCw, Rocket, Search, Users } from 'lucide-react';
import { api, DashboardApiError } from '../api';
import { useAuth } from '../auth';
import { Badge, Dialog, EmptyState, Meter, Notice, SecretDialog, Skeleton, errorMessage, formatDate, formatDateTime, formatNumber, useConfirm } from '../components/Ui';

type AccessStatus = 'PENDING' | 'APPROVED' | 'DISABLED' | 'REVOKED';
type Activity = { usedThisMonth: number; activeKeys: number; quotes: number; verifiedQuotes: number; liveQuotes: number; lastQuoteAt: string | null; feedbackCount: number };
type ApiKey = { id: string; keyPrefix: string; mode: 'TEST' | 'LIVE'; status: 'ACTIVE' | 'REVOKED'; lastUsedAt: string | null; createdAt: string };
type LiveStatus = 'NOT_REQUESTED' | 'REQUESTED' | 'APPROVED' | 'REJECTED' | 'SUSPENDED';
type Project = { id: string; name: string; status: 'ACTIVE' | 'ARCHIVED'; disabledByAdmin: boolean; monthlyRequestLimit: number; liveStatus: LiveStatus; liveDecisionNote: string | null; apiKeys: ApiKey[] };
type LiveRequest = {
  id: string; name: string; organizationId: string; liveStatus: Exclude<LiveStatus, 'NOT_REQUESTED'>; liveRequestedAt: string | null; liveDecidedAt: string | null;
  liveDecisionNote: string | null; liveRequest: { website: string; product: string; monthlyVolume: string } | null;
  organization: { name: string; accessStatus: AccessStatus }; pricesReady: boolean; verifiedTestQuotes: number;
};
type Decision = { organizationId: string; projectId: string; name: string; decision: 'APPROVED' | 'REJECTED' | 'SUSPENDED' };
const volumeLabel: Record<string, string> = { under_1k: 'under 1,000', '1k_10k': '1,000–10,000', '10k_100k': '10,000–100,000', over_100k: 'over 100,000' };
const liveLabel: Record<LiveStatus, [string, string]> = {
  NOT_REQUESTED: ['TEST only', 'neutral'], REQUESTED: ['LIVE requested', 'warn'], APPROVED: ['LIVE approved', 'ok'], REJECTED: ['LIVE declined', 'bad'], SUSPENDED: ['LIVE paused', 'bad'],
};
type Customer = {
  id: string; name: string; accessStatus: AccessStatus; monthlyRequestLimit: number; createdAt: string; projectCount: number;
  memberships: { role: string; user: { name: string; email: string } }[]; activity: Activity | null;
};
type CustomerDetail = Omit<Customer, 'activity' | 'projectCount'> & {
  accessRequestedAt: string | null; projects: Project[];
  quota: { periodEnd: string; organization: { used: number; remaining: number; limit: number }; projects: { id: string; used: number; remaining: number; limit: number }[] };
};
type Overview = { adoption: { organizations: number; approvedOrganizations: number; activeProjects: number; activeKeys: number }; access: { pendingOrganizations: number; restrictedOrganizations: number } };
type Feedback = { id: string; organizationId: string; organizationName: string; rating: string; comment: string | null; quoteId: string | null; createdAt: string; author: { name: string; email: string } | null; project: { id: string; name: string } | null };
type Tab = 'queue' | 'live' | 'customers' | 'feedback';
type Sort = 'newest' | 'usage' | 'recent';

const stages: readonly string[] = ['Signed up', 'Approved', 'Key created', 'First quote', 'Verified', 'Live'];
// Furthest activation step a customer has reached, from the owner's point of view.
const stageOf = (customer: Pick<Customer, 'accessStatus' | 'activity'>) => {
  const activity = customer.activity;
  if (customer.accessStatus === 'DISABLED' || customer.accessStatus === 'REVOKED') return -1;
  if (customer.accessStatus === 'PENDING') return 0;
  if (!activity) return 1;
  if (activity.liveQuotes > 0) return 5;
  if (activity.verifiedQuotes > 0) return 4;
  if (activity.quotes > 0) return 3;
  if (activity.activeKeys > 0) return 2;
  return 1;
};
const ownerOf = (customer: Pick<Customer, 'memberships'>) => customer.memberships.find((membership) => membership.role === 'OWNER')?.user;

function Stage({ customer }: { customer: Customer }) {
  const stage = stageOf(customer);
  if (stage < 0) return <Badge value={customer.accessStatus} />;
  return <span className="stage" aria-label={`Stage: ${stages[stage]}`}>
    <span className="stage-track" aria-hidden="true">{stages.map((label, index) => <i key={label} className={index <= stage ? 'on' : ''} />)}</span>
    <span>{stages[stage]}</span>
  </span>;
}

function DecisionDialog({ decision, busy, onClose, onSubmit }: { decision: Decision | null; busy: boolean; onClose: () => void; onSubmit: (note: string) => void }) {
  const [note, setNote] = useState('');
  useEffect(() => setNote(''), [decision]);
  const copy = decision && {
    APPROVED: { title: `Approve ${decision.name} for LIVE?`, body: 'They can create LIVE keys and charge real buyers straight away. We email their owners and admins.', label: 'Approve LIVE', required: false },
    REJECTED: { title: `Send ${decision.name} back?`, body: 'They stay on TEST and can fix things and ask again. Your reason is emailed to them.', label: 'Send back', required: true },
    SUSPENDED: { title: `Pause LIVE for ${decision.name}?`, body: 'Their LIVE keys stop working immediately (403 LIVE_ACCESS_SUSPENDED). TEST keeps working. Approving again restores the same keys.', label: 'Pause LIVE', required: true },
  }[decision.decision];
  return <Dialog open={Boolean(decision)} title={copy?.title ?? ''} onClose={onClose} footer={<>
    <button type="button" className="button" onClick={onClose} disabled={busy}>Cancel</button>
    <button type="button" className={`button ${decision?.decision === 'APPROVED' ? 'primary' : 'danger'}`} disabled={busy || (copy?.required && !note.trim())} onClick={() => onSubmit(note.trim())}>{busy ? 'Saving…' : copy?.label}</button>
  </>}>
    <div className="form">
      <p>{copy?.body}</p>
      <label className="field">{copy?.required ? 'Reason (sent to the seller)' : 'Note (optional, sent to the seller)'}
        <textarea rows={3} maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} placeholder={decision?.decision === 'REJECTED' ? 'e.g. Your pricing page is not live yet' : ''} />
      </label>
    </div>
  </Dialog>;
}

function QuotaEditor({ label, limit, onSave, disabled }: { label: string; limit: number; onSave: (value: number) => Promise<void>; disabled: boolean }) {
  const [value, setValue] = useState(String(limit));
  const [busy, setBusy] = useState(false);
  useEffect(() => setValue(String(limit)), [limit]);
  const parsed = Number(value);
  const valid = value.trim() !== '' && Number.isInteger(parsed) && parsed >= 0 && parsed <= 10_000_000;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!valid || parsed === limit) return;
    setBusy(true);
    try { await onSave(parsed); } finally { setBusy(false); }
  };
  return <form className="quota-editor" onSubmit={(event) => void submit(event)}>
    <label className="field inline">{label}<input type="number" min={0} max={10_000_000} step={1} value={value} onChange={(event) => setValue(event.target.value)} aria-invalid={!valid} disabled={disabled || busy} /></label>
    <button className="button small" disabled={disabled || busy || !valid || parsed === limit}>{busy ? 'Saving…' : 'Save limit'}</button>
  </form>;
}

export function OwnerConsolePage() {
  const { user, logout } = useAuth();
  const [tab, setTab] = useState<Tab>('queue');
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [overview, setOverview] = useState<Overview>();
  const [feedback, setFeedback] = useState<Feedback[]>();
  const [liveRequests, setLiveRequests] = useState<LiveRequest[]>();
  const [decision, setDecision] = useState<Decision | null>(null);
  const [loading, setLoading] = useState(true);
  const [listFailed, setListFailed] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | AccessStatus>('ALL');
  const [sort, setSort] = useState<Sort>('newest');
  const [ratingFilter, setRatingFilter] = useState('ALL');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<CustomerDetail>();
  const [detailLoading, setDetailLoading] = useState(false);
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const confirm = useConfirm();

  const describe = (failure: unknown, fallback: string) => failure instanceof DashboardApiError
    ? `${failure.message} (${failure.code}${failure.requestId ? ` · ${failure.requestId}` : ''})` : errorMessage(failure, fallback);

  const refresh = async () => {
    setLoading(true); setError('');
    const [summary, list, inbox, live] = await Promise.allSettled([api<Overview>('/admin/overview'), api<Customer[]>('/admin/organizations'), api<Feedback[]>('/admin/feedback'), api<LiveRequest[]>('/admin/live-requests')]);
    if (live.status === 'fulfilled') setLiveRequests(live.value); else setLiveRequests((current) => current ?? []);
    if (summary.status === 'fulfilled') setOverview(summary.value);
    if (list.status === 'fulfilled') setCustomers(list.value);
    if (inbox.status === 'fulfilled') setFeedback(inbox.value); else setFeedback((current) => current ?? []);
    setListFailed(list.status === 'rejected');
    const failure = list.status === 'rejected' ? list.reason : summary.status === 'rejected' ? summary.reason : null;
    if (failure) setError(describe(failure, 'Some owner data could not be loaded.'));
    setLoading(false);
  };
  useEffect(() => { void refresh(); }, []);

  const loadDetail = async (organizationId: string) => {
    setSelectedId(organizationId); setDetailLoading(true);
    try { setDetail(await api<CustomerDetail>(`/admin/organizations/${organizationId}`)); }
    catch (cause) { setError(describe(cause, 'Unable to load this customer.')); setDetail(undefined); setSelectedId(null); }
    finally { setDetailLoading(false); }
  };
  const closeDetail = () => { setSelectedId(null); setDetail(undefined); };

  // Every owner mutation refreshes both the list and the open customer.
  const mutate = async (success: string, path: string, body?: object, method = 'POST') => {
    setBusy(true); setError(''); setNotice('');
    try {
      await api(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
      setNotice(success);
      await refresh();
      if (selectedId) await loadDetail(selectedId);
    } catch (cause) { setError(describe(cause, 'That change could not be saved.')); }
    finally { setBusy(false); }
  };
  const setAccess = (customer: { id: string; name: string }, status: Exclude<AccessStatus, 'PENDING'>) => {
    const copy = {
      APPROVED: { title: `Approve ${customer.name}?`, body: 'They can create TEST keys and call the API straight away, within their monthly limit. Each project still needs its own LIVE approval before LIVE keys work.', label: 'Approve', success: `${customer.name} is approved. They can now create API keys.` },
      DISABLED: { title: `Pause ${customer.name}?`, body: 'API requests and key creation stop immediately. You can approve them again later.', label: 'Pause access', success: `${customer.name} is paused.` },
      REVOKED: { title: `Revoke ${customer.name}?`, body: 'Access ends immediately. Use this for workspaces that should not come back; pausing is reversible.', label: 'Revoke access', success: `${customer.name} is revoked.` },
    }[status];
    confirm.ask({ title: copy.title, body: <p>{copy.body}</p>, confirmLabel: copy.label, danger: status !== 'APPROVED',
      run: () => mutate(copy.success, `/admin/organizations/${customer.id}/access`, { status }) });
  };
  const createKey = async (organizationId: string, projectId: string, mode: 'TEST' | 'LIVE') => {
    setBusy(true); setError('');
    try {
      const result = await api<{ key: string }>(`/admin/organizations/${organizationId}/projects/${projectId}/api-keys`, { method: 'POST', body: JSON.stringify({ mode }) });
      setSecret(result.key);
      await loadDetail(organizationId); await refresh();
    } catch (cause) { setError(describe(cause, 'Unable to create the key.')); }
    finally { setBusy(false); }
  };

  const decide = async (note: string) => {
    if (!decision) return;
    const done = { APPROVED: 'approved for LIVE', REJECTED: 'sent back with your reason', SUSPENDED: 'paused for LIVE' }[decision.decision];
    await mutate(`${decision.name} ${done}. They have been emailed.`, `/admin/organizations/${decision.organizationId}/projects/${decision.projectId}/live`, { decision: decision.decision, ...(note ? { note } : {}) });
    setDecision(null);
  };
  const liveWaiting = (liveRequests ?? []).filter((entry) => entry.liveStatus === 'REQUESTED');
  const pending = customers.filter((customer) => customer.accessStatus === 'PENDING').sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt));
  const visible = useMemo(() => {
    const term = query.trim().toLowerCase();
    return customers
      .filter((customer) => statusFilter === 'ALL' || customer.accessStatus === statusFilter)
      .filter((customer) => !term || customer.name.toLowerCase().includes(term) || customer.memberships.some((membership) => membership.user.email.toLowerCase().includes(term)))
      .sort((a, b) => sort === 'usage' ? (b.activity?.usedThisMonth ?? 0) - (a.activity?.usedThisMonth ?? 0)
        : sort === 'recent' ? +new Date(b.activity?.lastQuoteAt ?? 0) - +new Date(a.activity?.lastQuoteAt ?? 0)
          : +new Date(b.createdAt) - +new Date(a.createdAt));
  }, [customers, query, statusFilter, sort]);
  const visibleFeedback = (feedback ?? []).filter((entry) => ratingFilter === 'ALL' || entry.rating === ratingFilter);
  const selectedCustomer = customers.find((customer) => customer.id === selectedId);
  const customerFeedback = (feedback ?? []).filter((entry) => entry.organizationId === selectedId);

  const tabs: [Tab, string, ReactNode, number | undefined][] = [
    ['queue', 'Review queue', <Inbox size={16} aria-hidden="true" />, pending.length],
    ['live', 'Go-live requests', <Rocket size={16} aria-hidden="true" />, liveWaiting.length],
    ['customers', 'Customers', <Users size={16} aria-hidden="true" />, customers.length],
    ['feedback', 'Feedback', <MessageSquareText size={16} aria-hidden="true" />, feedback?.length],
  ];

  return <div className="owner">
    <header className="owner-bar">
      <span className="brand light"><span className="brand-mark">₹</span>LocalPrice<span className="owner-tag">Owner</span></span>
      <nav className="owner-tabs" aria-label="Owner console">
        {tabs.map(([id, label, icon, count]) => <button key={id} className={tab === id ? 'active' : ''} aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)}>
          {icon}{label}{count !== undefined && <span className={`count ${(id === 'queue' || id === 'live') && count > 0 ? 'hot' : ''}`}>{count}</span>}
        </button>)}
      </nav>
      <div className="owner-account">
        <span className="account-text"><strong>{user?.name}</strong><small>{user?.email}</small></span>
        <button className="button on-dark" onClick={() => void logout().then(() => { window.location.href = '/owner/login'; })}><LogOut size={15} aria-hidden="true" />Log out</button>
      </div>
    </header>

    <main className="owner-main">
      <div className="owner-summary">
        <dl>
          <div><dt>Waiting for review</dt><dd className="num">{formatNumber(overview?.access.pendingOrganizations ?? null)}</dd></div>
          <div><dt>Approved customers</dt><dd className="num">{formatNumber(overview?.adoption.approvedOrganizations ?? null)}</dd></div>
          <div><dt>Live customers</dt><dd className="num">{formatNumber(customers.filter((customer) => stageOf(customer) === 5).length)}</dd></div>
          <div><dt>Active projects</dt><dd className="num">{formatNumber(overview?.adoption.activeProjects ?? null)}</dd></div>
          <div><dt>Active keys</dt><dd className="num">{formatNumber(overview?.adoption.activeKeys ?? null)}</dd></div>
        </dl>
        <button className="button" disabled={loading || busy} onClick={() => void refresh()}><RefreshCw size={15} aria-hidden="true" />{loading ? 'Refreshing…' : 'Refresh'}</button>
      </div>
      {error && <Notice tone="bad" action={<button className="button small" onClick={() => void refresh()}>Try again</button>}>{error}</Notice>}
      {notice && <Notice tone="ok">{notice}</Notice>}

      {tab === 'queue' && <section className="panel flush">
        <div className="panel-head"><div><h2>Review queue</h2><p>Oldest first. Approving unlocks API keys for that workspace right away.</p></div></div>
        {loading && !customers.length ? <Skeleton rows={4} /> : listFailed && !customers.length ? <EmptyState icon={Inbox} title="The queue could not be loaded">This does not mean it is empty. Use Try again above.</EmptyState>
          : pending.length ? <ul className="queue">{pending.map((customer) => {
            const owner = ownerOf(customer);
            return <li key={customer.id}>
              <button className="queue-main" onClick={() => void loadDetail(customer.id)}>
                <strong>{customer.name}</strong>
                <span>{owner ? `${owner.name} · ${owner.email}` : 'No owner on record'}</span>
                <small>Signed up {formatDate(customer.createdAt)} · {customer.projectCount} project{customer.projectCount === 1 ? '' : 's'} prepared · limit {formatNumber(customer.monthlyRequestLimit)}/month</small>
              </button>
              <div className="queue-actions">
                <button className="button" onClick={() => void loadDetail(customer.id)}>Review</button>
                <button className="button primary" disabled={busy} onClick={() => setAccess(customer, 'APPROVED')}>Approve</button>
              </div>
            </li>;
          })}</ul> : <EmptyState icon={Inbox} title="All caught up">New sign-ups that request access will appear here.</EmptyState>}
      </section>}

      {tab === 'live' && <section className="panel flush">
        <div className="panel-head"><div><h2>Go-live requests</h2><p>Projects asking for LIVE keys. Check the website and that prices are published before approving.</p></div></div>
        {!liveRequests ? <Skeleton rows={4} /> : liveRequests.length ? <ul className="queue">{liveRequests.map((entry) => <li key={entry.id}>
          <div className="queue-main static">
            <strong>{entry.organization.name} · {entry.name} <Badge tone={liveLabel[entry.liveStatus][1]}>{liveLabel[entry.liveStatus][0]}</Badge></strong>
            {entry.liveRequest && <span><a className="text-link" href={entry.liveRequest.website} target="_blank" rel="noreferrer noopener">{entry.liveRequest.website}</a> · {volumeLabel[entry.liveRequest.monthlyVolume] ?? entry.liveRequest.monthlyVolume} checkouts/month</span>}
            {entry.liveRequest && <span className="request-text">{entry.liveRequest.product}</span>}
            <small>
              {entry.liveRequestedAt ? `Asked ${formatDateTime(entry.liveRequestedAt)}` : 'Approved before LIVE review existed'}
              {' · '}{entry.pricesReady ? 'prices published' : 'no published prices'}
              {' · '}{entry.verifiedTestQuotes ? `${formatNumber(entry.verifiedTestQuotes)} TEST checkouts verified` : 'no TEST checkout verified yet'}
              {entry.organization.accessStatus !== 'APPROVED' && ` · workspace ${entry.organization.accessStatus.toLowerCase()}`}
              {entry.liveDecisionNote && ` · note: ${entry.liveDecisionNote}`}
            </small>
          </div>
          <div className="queue-actions">
            <button className="button" onClick={() => void loadDetail(entry.organizationId)}>Customer</button>
            {entry.liveStatus === 'REQUESTED' && <button className="button" disabled={busy} onClick={() => setDecision({ organizationId: entry.organizationId, projectId: entry.id, name: entry.name, decision: 'REJECTED' })}>Send back</button>}
            {entry.liveStatus === 'APPROVED' && <button className="button danger-outline" disabled={busy} onClick={() => setDecision({ organizationId: entry.organizationId, projectId: entry.id, name: entry.name, decision: 'SUSPENDED' })}>Pause LIVE</button>}
            {entry.liveStatus !== 'APPROVED' && entry.liveStatus !== 'REJECTED' && <button className="button primary" disabled={busy} onClick={() => setDecision({ organizationId: entry.organizationId, projectId: entry.id, name: entry.name, decision: 'APPROVED' })}>{entry.liveStatus === 'SUSPENDED' ? 'Restore LIVE' : 'Approve LIVE'}</button>}
          </div>
        </li>)}</ul> : <EmptyState icon={Rocket} title="No go-live requests yet">When a seller asks to use LIVE keys, it shows up here.</EmptyState>}
      </section>}

      {tab === 'customers' && <section className="panel flush">
        <div className="panel-head wrap">
          <div><h2>Customers</h2><p>How far each workspace has got, and how much of its limit it uses this month.</p></div>
          <div className="filters">
            <label className="search"><Search size={15} aria-hidden="true" /><input type="search" placeholder="Search name or email" value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Search customers" /></label>
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as typeof statusFilter)} aria-label="Filter by access">
              <option value="ALL">All access states</option><option value="PENDING">Pending</option><option value="APPROVED">Approved</option><option value="DISABLED">Paused</option><option value="REVOKED">Revoked</option>
            </select>
            <select value={sort} onChange={(event) => setSort(event.target.value as Sort)} aria-label="Sort customers">
              <option value="newest">Newest first</option><option value="usage">Most usage this month</option><option value="recent">Most recent quote</option>
            </select>
          </div>
        </div>
        {loading && !customers.length ? <Skeleton rows={6} /> : visible.length ? <div className="table-wrap"><table className="interactive">
          <thead><tr><th>Customer</th><th>Access</th><th>Progress</th><th className="meter-col">This month</th><th className="right">Quotes</th><th>Last quote</th><th className="right">Feedback</th></tr></thead>
          <tbody>{visible.map((customer) => {
            const owner = ownerOf(customer);
            const used = customer.activity?.usedThisMonth ?? 0;
            return <tr key={customer.id} tabIndex={0} className={selectedId === customer.id ? 'selected' : undefined} onClick={() => void loadDetail(customer.id)} onKeyDown={(event) => { if (event.key === 'Enter') void loadDetail(customer.id); }}>
              <td><strong>{customer.name}</strong><small className="cell-sub">{owner?.email ?? 'No owner'}</small></td>
              <td><Badge value={customer.accessStatus}>{customer.accessStatus === 'DISABLED' ? 'Paused' : undefined}</Badge></td>
              <td><Stage customer={customer} /></td>
              <td className="meter-col"><Meter used={used} limit={customer.monthlyRequestLimit} label={`${customer.name} usage`} /><small className="cell-sub num">{formatNumber(used)} / {formatNumber(customer.monthlyRequestLimit)}</small></td>
              <td className="right num">{customer.activity ? <>{formatNumber(customer.activity.quotes)}<small className="cell-sub">{formatNumber(customer.activity.verifiedQuotes)} verified</small></> : '—'}</td>
              <td>{customer.activity?.lastQuoteAt ? formatDate(customer.activity.lastQuoteAt) : <span className="muted">Never</span>}</td>
              <td className="right num">{customer.activity?.feedbackCount ? customer.activity.feedbackCount : <span className="muted">0</span>}</td>
            </tr>;
          })}</tbody>
        </table></div> : <EmptyState icon={Users} title={customers.length ? 'No customers match' : 'No customers yet'}>{customers.length ? 'Clear the search or filter.' : 'Workspaces appear here as soon as someone signs up.'}</EmptyState>}
      </section>}

      {tab === 'feedback' && <section className="panel flush">
        <div className="panel-head wrap">
          <div><h2>Feedback</h2><p>Everything customers sent from their dashboard, newest first.</p></div>
          <select value={ratingFilter} onChange={(event) => setRatingFilter(event.target.value)} aria-label="Filter by rating">
            <option value="ALL">All ratings</option><option value="VERY_USEFUL">Very useful</option><option value="USEFUL">Useful</option><option value="NOT_SURE">Not sure</option><option value="NOT_USEFUL">Not useful</option>
          </select>
        </div>
        {!feedback ? <Skeleton rows={4} /> : visibleFeedback.length ? <ul className="feedback-list">{visibleFeedback.map((entry) => <li key={entry.id}>
          <div className="feedback-meta"><Badge value={entry.rating} /><button className="text-link" onClick={() => void loadDetail(entry.organizationId)}>{entry.organizationName}</button><time>{formatDateTime(entry.createdAt)}</time></div>
          {entry.comment ? <p className="feedback-text">{entry.comment}</p> : <p className="feedback-text muted">No comment, rating only.</p>}
          <small>{entry.author ? `${entry.author.name} · ${entry.author.email}` : 'Unknown author'}{entry.project ? ` · ${entry.project.name}` : ''}{entry.quoteId ? ` · ${entry.quoteId}` : ''}</small>
        </li>)}</ul> : <EmptyState icon={MessageSquareText} title="No feedback yet">Customers can send feedback from the Feedback page in their dashboard.</EmptyState>}
      </section>}
    </main>

    <Dialog open={Boolean(selectedId)} title={detail?.name ?? selectedCustomer?.name ?? 'Customer'} onClose={closeDetail} wide>
      {detailLoading && !detail ? <Skeleton rows={6} /> : detail && <div className="customer">
        <div className="customer-head">
          <div>
            <div className="badge-row"><Badge value={detail.accessStatus}>{detail.accessStatus === 'DISABLED' ? 'Paused' : undefined}</Badge>{selectedCustomer && <Stage customer={selectedCustomer} />}</div>
            <p className="hint">Signed up {formatDate(detail.createdAt)}{detail.accessRequestedAt ? ` · requested access ${formatDateTime(detail.accessRequestedAt)}` : ' · has not requested access yet'}</p>
          </div>
          <div className="customer-actions">
            {detail.accessStatus !== 'APPROVED' && <button className="button primary" disabled={busy} onClick={() => setAccess(detail, 'APPROVED')}>{detail.accessStatus === 'PENDING' ? 'Approve' : 'Approve again'}</button>}
            {detail.accessStatus === 'APPROVED' && <button className="button" disabled={busy} onClick={() => setAccess(detail, 'DISABLED')}>Pause access</button>}
            {detail.accessStatus !== 'REVOKED' && <button className="button danger-outline" disabled={busy} onClick={() => setAccess(detail, 'REVOKED')}>Revoke</button>}
          </div>
        </div>

        <section className="customer-section">
          <h3>People</h3>
          <ul className="people compact">{detail.memberships.map((membership) => <li key={membership.user.email}>
            <span className="avatar" aria-hidden="true">{membership.user.name.slice(0, 1).toUpperCase()}</span>
            <span><strong>{membership.user.name}</strong><small><a className="text-link" href={`mailto:${membership.user.email}`}>{membership.user.email}</a></small></span>
            <Badge value={membership.role} tone="neutral" />
          </li>)}</ul>
        </section>

        <section className="customer-section">
          <h3>Monthly limit</h3>
          <div className="quota-figure small"><strong className="num">{formatNumber(detail.quota.organization.used)}</strong><span>of {formatNumber(detail.quota.organization.limit)} used · resets {formatDate(detail.quota.periodEnd)}</span></div>
          <Meter used={detail.quota.organization.used} limit={detail.quota.organization.limit} label="Workspace usage" />
          <QuotaEditor label="Workspace limit per month" limit={detail.monthlyRequestLimit} disabled={busy}
            onSave={(value) => mutate(`Workspace limit set to ${formatNumber(value)}.`, `/admin/organizations/${detail.id}/quota`, { monthlyRequestLimit: value }, 'PATCH')} />
          <p className="hint">0 stops all usage. Each project also has its own limit below; both must have room.</p>
        </section>

        <section className="customer-section">
          <h3>Projects and keys</h3>
          {detail.projects.length === 0 ? <p className="hint">No projects yet. The customer can create one before or after approval.</p> : detail.projects.map((project) => {
            const usage = detail.quota.projects.find((entry) => entry.id === project.id);
            const path = `/admin/organizations/${detail.id}/projects/${project.id}`;
            const usable = detail.accessStatus === 'APPROVED' && project.status === 'ACTIVE' && !project.disabledByAdmin;
            return <article className="project-card" key={project.id}>
              <div className="project-card-head">
                <div><strong>{project.name}</strong><div className="badge-row"><Badge value={project.disabledByAdmin ? 'DISABLED' : project.status}>{project.disabledByAdmin ? 'Disabled by you' : undefined}</Badge><Badge tone={liveLabel[project.liveStatus][1]}>{liveLabel[project.liveStatus][0]}</Badge><small className="num">{formatNumber(usage?.used ?? 0)} / {formatNumber(project.monthlyRequestLimit)} this month</small></div></div>
                <div className="row-actions">
                  {usable && <><button className="button small" disabled={busy} onClick={() => void createKey(detail.id, project.id, 'TEST')}>New TEST key</button>{project.liveStatus === 'APPROVED' && <button className="button small" disabled={busy} onClick={() => void createKey(detail.id, project.id, 'LIVE')}>New LIVE key</button>}</>}
                  {project.liveStatus === 'APPROVED'
                    ? <button className="button small" disabled={busy} onClick={() => setDecision({ organizationId: detail.id, projectId: project.id, name: project.name, decision: 'SUSPENDED' })}>Pause LIVE</button>
                    : <button className="button small" disabled={busy} onClick={() => setDecision({ organizationId: detail.id, projectId: project.id, name: project.name, decision: 'APPROVED' })}>{project.liveStatus === 'SUSPENDED' ? 'Restore LIVE' : 'Approve LIVE'}</button>}
                  <button className={`text-link ${project.disabledByAdmin ? '' : 'danger'}`} disabled={busy} onClick={() => confirm.ask({
                    title: `${project.disabledByAdmin ? 'Enable' : 'Disable'} ${project.name}?`,
                    body: <p>{project.disabledByAdmin ? 'Its active keys will work again immediately.' : 'Requests with this project’s keys are rejected immediately. The customer cannot re-enable it.'}</p>,
                    confirmLabel: project.disabledByAdmin ? 'Enable project' : 'Disable project', danger: !project.disabledByAdmin,
                    run: () => mutate(`${project.name} ${project.disabledByAdmin ? 'enabled' : 'disabled'}.`, `${path}/access`, { status: project.disabledByAdmin ? 'ACTIVE' : 'ARCHIVED' }),
                  })}>{project.disabledByAdmin ? 'Enable project' : 'Disable project'}</button>
                </div>
              </div>
              <QuotaEditor label="Project limit per month" limit={project.monthlyRequestLimit} disabled={busy}
                onSave={(value) => mutate(`${project.name} limit set to ${formatNumber(value)}.`, `${path}/quota`, { monthlyRequestLimit: value }, 'PATCH')} />
              {project.apiKeys.length ? <ul className="key-list">{project.apiKeys.map((key) => <li key={key.id} className={key.status !== 'ACTIVE' ? 'muted-row' : undefined}>
                <code>{key.keyPrefix}…</code><Badge value={key.mode} /><Badge value={key.status} />
                <small>{key.lastUsedAt ? `used ${formatDateTime(key.lastUsedAt)}` : 'never used'}</small>
                {key.status === 'ACTIVE' && <button className="text-link danger" disabled={busy} onClick={() => confirm.ask({
                  title: 'Revoke this key?', body: <p>Requests using <code>{key.keyPrefix}…</code> are rejected immediately. This cannot be undone.</p>, confirmLabel: 'Revoke key', danger: true,
                  run: () => mutate('Key revoked.', `${path}/api-keys/${key.id}/revoke`),
                })}>Revoke</button>}
              </li>)}</ul> : <p className="hint">No keys yet.</p>}
            </article>;
          })}
        </section>

        <section className="customer-section">
          <h3>Their feedback</h3>
          {customerFeedback.length ? <ul className="feedback-list compact">{customerFeedback.map((entry) => <li key={entry.id}>
            <div className="feedback-meta"><Badge value={entry.rating} /><time>{formatDateTime(entry.createdAt)}</time></div>
            {entry.comment && <p className="feedback-text">{entry.comment}</p>}
          </li>)}</ul> : <p className="hint">No feedback from this customer yet.</p>}
        </section>
      </div>}
    </Dialog>
    <DecisionDialog decision={decision} busy={busy} onClose={() => setDecision(null)} onSubmit={(note) => void decide(note)} />
    <SecretDialog secret={secret} onClose={() => setSecret('')} audience="Send it to the customer through a secure channel; it cannot be recovered later." />
    {confirm.element}
  </div>;
}
