import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Check, Circle, Globe2, KeyRound, Rocket, ShieldCheck } from 'lucide-react';
import { api, DashboardApiError } from '../api';
import { useDashboard } from '../components/DashboardLayout';
import { Badge, CopyButton, Dialog, EmptyState, Notice, PageHeader, Panel, SecretDialog, Skeleton, errorMessage, formatDate, formatDateTime, useConfirm } from '../components/Ui';

type Key = { id: string; maskedKey: string; mode: 'TEST' | 'LIVE'; status: string; label: string | null; allowedIps: string[]; createdAt: string; lastUsedAt: string | null };
type CreatedKey = Key & { key: string };
type LiveStatus = 'NOT_REQUESTED' | 'REQUESTED' | 'APPROVED' | 'REJECTED' | 'SUSPENDED';
type LiveAccess = {
  status: LiveStatus; requestedAt: string | null; decidedAt: string | null; note: string | null; requireBuyerCountry: boolean; canRequest: boolean;
  request: { website: string; product: string; monthlyVolume: string } | null;
  checklist: { workspaceApproved: boolean; pricesReady: boolean; testCheckoutVerified: boolean };
};

const volumes = [['under_1k', 'Under 1,000'], ['1k_10k', '1,000 – 10,000'], ['10k_100k', '10,000 – 100,000'], ['over_100k', 'Over 100,000']] as const;
const liveBadge: Record<LiveStatus, [string, string]> = {
  NOT_REQUESTED: ['TEST only', 'neutral'], REQUESTED: ['LIVE under review', 'warn'], APPROVED: ['LIVE approved', 'ok'],
  REJECTED: ['LIVE needs changes', 'bad'], SUSPENDED: ['LIVE paused', 'bad'],
};

function GoLive({ live, base, canManage, onChange }: { live: LiveAccess; base: string; canManage: boolean; onChange: (next: LiveAccess) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setBusy(true); setError('');
    const form = new FormData(event.currentTarget);
    try {
      onChange(await api<LiveAccess>(`${base}/live/request`, { method: 'POST', body: JSON.stringify({
        website: String(form.get('website') ?? '').trim(), product: String(form.get('product') ?? '').trim(), monthlyVolume: form.get('monthlyVolume'),
      }) }));
    } catch (cause) { setError(errorMessage(cause, 'Unable to send the request.')); }
    finally { setBusy(false); }
  };

  if (live.status === 'APPROVED') return null;
  if (live.status === 'REQUESTED') return <Notice tone="info" title="LIVE access is being reviewed">
    Sent {formatDateTime(live.requestedAt)} for {live.request?.website}. We check each project by hand and email your owners and admins with the decision. TEST keys keep working meanwhile.
  </Notice>;
  if (live.status === 'SUSPENDED') return <Notice tone="bad" title="LIVE access is paused for this project">
    {live.note ? `Reason: ${live.note}. ` : ''}LIVE requests return 403 until this is resolved. Reply to our email or use Feedback to reach us.
  </Notice>;

  const items = [
    { done: live.checklist.workspaceApproved, label: 'Workspace approved', hint: 'We review each new workspace first.', to: '/app' },
    { done: live.checklist.pricesReady, label: 'India prices published', hint: 'So we know what your buyers will pay.', to: '/app/pricing' },
    { done: live.checklist.testCheckoutVerified, label: 'A TEST checkout verified', hint: 'Shows your server verifies quotes before charging.', to: '/docs/#quickstart', optional: true },
  ];
  return <Panel title={<span className="panel-title-icon"><Rocket size={18} aria-hidden="true" />Go live</span>}
    description="LIVE keys charge real buyers, so we approve each project before it can use them. It usually takes a working day.">
    {live.status === 'REJECTED' && <Notice tone="warn" title="Your last request needs changes">{live.note ?? 'See the email we sent you.'} Fix it and send the request again below.</Notice>}
    <div className="golive">
      <ul className="checklist">{items.map((item) => <li key={item.label} className={item.done ? 'done' : ''}>
        {item.done ? <Check size={16} aria-hidden="true" /> : <Circle size={16} aria-hidden="true" />}
        <span><strong>{item.label}{item.optional ? <small> · recommended</small> : null}</strong><small>{item.done ? 'Done' : item.to.startsWith('/docs') ? <a className="text-link" href={item.to} target="_blank" rel="noreferrer">{item.hint}</a> : <Link className="text-link" to={item.to}>{item.hint}</Link>}</small></span>
      </li>)}</ul>
      {canManage ? <form className="form" onSubmit={(event) => void submit(event)}>
        <label className="field">Website where buyers pay<input name="website" type="url" required placeholder="https://yourproduct.com/pricing" defaultValue={live.request?.website ?? ''} disabled={!live.canRequest || busy} /></label>
        <label className="field">What you sell<textarea name="product" required minLength={10} maxLength={600} rows={3} placeholder="An AI writing tool for students, $9 and $29 monthly plans" defaultValue={live.request?.product ?? ''} disabled={!live.canRequest || busy} /></label>
        <label className="field">India checkouts you expect per month
          <select name="monthlyVolume" defaultValue={live.request?.monthlyVolume ?? '1k_10k'} disabled={!live.canRequest || busy}>{volumes.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
        </label>
        {error && <Notice tone="bad">{error}</Notice>}
        <div><button className="button primary" disabled={!live.canRequest || busy}>{busy ? 'Sending…' : live.status === 'REJECTED' ? 'Send again' : 'Request LIVE access'}</button></div>
        {!live.canRequest && <p className="hint">Finish the required steps first.</p>}
      </form> : <p className="hint">An owner or admin can request LIVE access.</p>}
    </div>
  </Panel>;
}

function RestrictDialog({ apiKey, path, onClose, onSaved }: { apiKey: Key | null; path: string; onClose: () => void; onSaved: () => void }) {
  const [label, setLabel] = useState('');
  const [ips, setIps] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { setLabel(apiKey?.label ?? ''); setIps(apiKey?.allowedIps.join('\n') ?? ''); setError(''); }, [apiKey]);
  const save = async () => {
    if (!apiKey) return;
    setBusy(true); setError('');
    try {
      const allowedIps = ips.split(/[\s,]+/).map((entry) => entry.trim()).filter(Boolean);
      try {
        await api(`${path}/${apiKey.id}`, { method: 'PATCH', body: JSON.stringify({ label: label.trim() || null, allowedIps }) });
      } catch (cause) {
        // Point at the entry the server rejected instead of a generic validation error.
        const issue = cause instanceof DashboardApiError && Array.isArray(cause.details) ? cause.details[0] as { path?: (string | number)[]; message?: string } : undefined;
        const index = issue?.path?.[0] === 'allowedIps' ? issue.path[1] : undefined;
        if (issue?.message) throw new Error(typeof index === 'number' ? `“${allowedIps[index]}”: ${issue.message}` : issue.message);
        throw cause;
      }
      onSaved(); onClose();
    } catch (cause) { setError(errorMessage(cause, 'Unable to save these limits.')); }
    finally { setBusy(false); }
  };
  return <Dialog open={Boolean(apiKey)} title="Limit where this key works" onClose={onClose} footer={<>
    <button type="button" className="button" onClick={onClose} disabled={busy}>Cancel</button>
    <button type="button" className="button primary" onClick={() => void save()} disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
  </>}>
    <div className="form">
      <p>A leaked key is useless if it only works from your own servers. Requests from any other address get <code>403 API_KEY_IP_NOT_ALLOWED</code>.</p>
      <label className="field">Name<input value={label} maxLength={80} placeholder="e.g. Production server" onChange={(event) => setLabel(event.target.value)} /></label>
      <label className="field">Allowed server addresses
        <textarea rows={4} value={ips} placeholder={'203.0.113.7\n203.0.113.0/24'} onChange={(event) => setIps(event.target.value)} spellCheck={false} />
        <small>One per line: an IP address or a range. Leave empty to allow any address. Serverless hosts often change addresses; use this only if your servers have fixed outbound IPs.</small>
      </label>
      {error && <Notice tone="bad">{error}</Notice>}
    </div>
  </Dialog>;
}

export function ApiKeysPage() {
  const { organization, projects, canManage } = useDashboard();
  const [selection, setSelection] = useState('');
  const projectId = projects.find((project) => project.id === selection)?.id ?? projects[0]?.id ?? '';
  const [keys, setKeys] = useState<Key[]>([]);
  const [live, setLive] = useState<LiveAccess>();
  const [secret, setSecret] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [restricting, setRestricting] = useState<Key | null>(null);
  const confirm = useConfirm();
  const base = `/organizations/${organization.id}/projects/${projectId}`;
  const path = `${base}/api-keys`;
  const approved = organization.accessStatus === 'APPROVED';
  const liveApproved = live?.status === 'APPROVED';
  const baseUrl = `${window.location.origin}/v1`;
  const priceList = (projects.find((project) => project.id === projectId)?.pricingConfig as { priceList?: { plans?: { planId: string }[] } } | null | undefined)?.priceList;
  const planIds = (priceList?.plans ?? []).map((plan) => plan.planId);
  const examplePlan = planIds[0] ?? 'pro';
  const auth = '-H "Authorization: Bearer $LOCALPRICE_API_KEY"';
  const shell = (...parts: string[]) => parts.join(' \\\n  ');
  const listSnippet = shell(`curl ${baseUrl}/prices/plans`, auth);
  const quoteSnippet = shell(`curl -X POST ${baseUrl}/prices/quote`, auth, '-H "Content-Type: application/json"',
    '-H "Idempotency-Key: order-1234"', `-d '{"planId":"${examplePlan}","targetMarket":"IN","buyerCountry":"IN"}'`);
  const verifySnippet = shell(`curl -X POST ${baseUrl}/prices/quotes/$QUOTE_ID/verify`, auth, '-H "Content-Type: application/json"', `-d '{"paymentCountry":"IN"}'`);

  useEffect(() => {
    let active = true;
    setKeys([]); setLive(undefined); setError(''); setSecret('');
    if (!projectId) { setLoading(false); return; }
    setLoading(true);
    void Promise.all([api<Key[]>(path), api<LiveAccess>(`${base}/live`)])
      .then(([result, access]) => { if (active) { setKeys(result); setLive(access); } })
      .catch((cause) => { if (active) setError(errorMessage(cause, 'Unable to load API keys.')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [path, base, projectId]);

  const reloadKeys = async () => setKeys(await api<Key[]>(path));
  const mutate = async (operation: 'create' | 'revoke' | 'rotate', key?: Key, mode?: 'TEST' | 'LIVE') => {
    setBusy(true); setError('');
    try {
      const result = await api<CreatedKey | Key>(operation === 'create' ? path : `${path}/${key!.id}/${operation}`, {
        method: 'POST', ...(mode ? { body: JSON.stringify({ mode }) } : {}),
      });
      if ('key' in result) setSecret(result.key);
      await reloadKeys();
    } catch (cause) { setError(errorMessage(cause, 'Unable to update the API key.')); }
    finally { setBusy(false); }
  };
  const ask = (operation: 'revoke' | 'rotate', key: Key) => confirm.ask({
    title: operation === 'revoke' ? 'Revoke this key?' : 'Replace this key?',
    body: <p>{operation === 'revoke' ? 'Requests using' : 'A new key is created and'} <code>{key.maskedKey}</code> {operation === 'revoke' ? 'will be rejected immediately. This cannot be undone.' : 'stops working immediately. Update your backend with the new key right away. The name and address limits carry over.'}</p>,
    confirmLabel: operation === 'revoke' ? 'Revoke key' : 'Replace key', danger: true,
    run: () => mutate(operation, key),
  });
  const setCountryCheck = (requireBuyerCountry: boolean) => confirm.ask({
    title: requireBuyerCountry ? 'Require the buyer’s country?' : 'Make the buyer’s country optional?',
    body: requireBuyerCountry
      ? <p>Every quote request without <code>buyerCountry</code> will fail with <code>400 BUYER_COUNTRY_REQUIRED</code>, in TEST and LIVE. Make sure your server sends it first.</p>
      : <p>Quotes without <code>buyerCountry</code> will be accepted again. Buyers you place outside India are still refused.</p>,
    confirmLabel: requireBuyerCountry ? 'Require it' : 'Make optional', danger: requireBuyerCountry,
    run: async () => {
      try {
        const result = await api<{ requireBuyerCountry: boolean }>(`${base}/security`, { method: 'PUT', body: JSON.stringify({ requireBuyerCountry }) });
        setLive((current) => current ? { ...current, requireBuyerCountry: result.requireBuyerCountry } : current);
      } catch (cause) { setError(errorMessage(cause, 'Unable to change this setting.')); }
    },
  });

  if (!projects.length) return <>
    <PageHeader title="API keys" description="Keys let your backend call LocalPrice." />
    <Panel><EmptyState icon={KeyRound} title="Create a project first" action={<Link className="button primary" to="/app/projects">Create project</Link>}>Keys belong to a project, so each product has its own.</EmptyState></Panel>
  </>;

  return <>
    <PageHeader title="API keys" description="TEST keys are for development. LIVE keys charge real buyers and unlock once we approve the project. Both count toward the same quota."
      actions={canManage && approved && <>
        <button className="button" disabled={busy || loading} onClick={() => void mutate('create', undefined, 'TEST')}>New TEST key</button>
        <button className="button primary" disabled={busy || loading || !liveApproved} title={liveApproved ? undefined : 'Request LIVE access for this project first'} onClick={() => void mutate('create', undefined, 'LIVE')}>New LIVE key</button>
      </>} />
    {error && <Notice tone="bad">{error}</Notice>}
    {!approved && <Notice tone="warn" title="Keys unlock after approval">You can still create projects and set your India prices now.</Notice>}
    <div className="toolbar">
      <label className="field inline">Project<select value={projectId} disabled={busy} onChange={(event) => setSelection(event.target.value)}>{projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select></label>
      {live && <div className="badge-row"><Badge tone={liveBadge[live.status][1]}>{liveBadge[live.status][0]}</Badge></div>}
    </div>

    {live && approved && <GoLive live={live} base={base} canManage={canManage} onChange={setLive} />}

    <Panel flush>
      {loading ? <Skeleton rows={3} /> : keys.length ? <div className="table-wrap"><table>
        <thead><tr><th>Key</th><th>Mode</th><th>Status</th><th>Works from</th><th>Created</th><th>Last used</th><th><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>{keys.map((key) => <tr key={key.id} className={key.status !== 'ACTIVE' ? 'muted-row' : undefined}>
          <td><code>{key.maskedKey}</code>{key.label && <small className="key-label">{key.label}</small>}</td>
          <td><Badge value={key.mode} /></td>
          <td><Badge value={key.status} /></td>
          <td>{key.allowedIps.length ? <span className="ip-summary" title={key.allowedIps.join(', ')}><ShieldCheck size={14} aria-hidden="true" />{key.allowedIps.length === 1 ? key.allowedIps[0] : `${key.allowedIps.length} addresses`}</span> : <span className="muted">Anywhere</span>}</td>
          <td>{formatDate(key.createdAt)}</td>
          <td>{key.lastUsedAt ? formatDateTime(key.lastUsedAt) : <span className="muted">Never</span>}</td>
          <td className="row-actions">{canManage && key.status === 'ACTIVE' && <>
            <button className="text-link" disabled={busy} onClick={() => setRestricting(key)}>Limit</button>
            <button className="text-link" disabled={!approved || busy || (key.mode === 'LIVE' && !liveApproved)} onClick={() => ask('rotate', key)}>Replace</button>
            <button className="text-link danger" disabled={busy} onClick={() => ask('revoke', key)}>Revoke</button>
          </>}</td>
        </tr>)}</tbody>
      </table></div> : <EmptyState icon={KeyRound} title={error ? 'Keys could not be loaded' : 'No keys for this project yet'}>{approved ? 'Create a TEST key to start integrating.' : 'Keys can be created once your workspace is approved.'}</EmptyState>}
    </Panel>

    {live && <Panel title={<span className="panel-title-icon"><Globe2 size={18} aria-hidden="true" />Who gets India prices</span>}
      description="India prices are for buyers in India. Tell us where each buyer is, and we refuse the India price for anyone else.">
      <ol className="handoff">
        <li><strong>When you quote</strong><span>Send <code>buyerCountry</code>, from the buyer’s IP address or billing address. A buyer outside India gets <code>422 BUYER_OUTSIDE_MARKET</code>; show them your regular price.</span></li>
        <li><strong>When you charge</strong><span>Send <code>paymentCountry</code> to verify: the card’s issuing country, or <code>IN</code> for UPI. A foreign payment method gets <code>422 PAYMENT_COUNTRY_MISMATCH</code>, which stops VPN users from paying India prices.</span></li>
        <li><strong>Require it</strong><span className="setting-line">
          <span>{live.requireBuyerCountry ? 'Every quote must include buyerCountry.' : 'buyerCountry is optional; quotes without it are allowed.'}</span>
          {canManage && <button type="button" className="button small" onClick={() => setCountryCheck(!live.requireBuyerCountry)}>{live.requireBuyerCountry ? 'Make optional' : 'Require on every quote'}</button>}
        </span></li>
      </ol>
    </Panel>}

    <Panel title="Hand-off to your developer" description="Everything they need to integrate, in one place.">
      <ol className="handoff">
        <li><strong>The API key</strong><span>Share it through a password manager or secret store, never in chat or email. Full keys are only shown once, when created.</span></li>
        <li><strong>The API base URL</strong><span className="copy-line"><code>{baseUrl}</code><CopyButton value={baseUrl} className="button small" /></span></li>
        <li><strong>The integration guide</strong><span><a className="text-link" href="/docs/#plans" target="_blank" rel="noreferrer">Plans guide</a> for fixed plans, or the <a className="text-link" href="/docs/#quickstart" target="_blank" rel="noreferrer">quick start</a> for any amount. Always verify the quote on your server before checkout.</span></li>
      </ol>
    </Panel>

    <Panel title="Checkout with your plans" description={planIds.length ? `Uses the plans published for this project: ${planIds.join(', ')}.` : 'Publish your India prices in Plans & pricing first; these calls return 409 until you do.'}
      actions={<Link className="text-link" to="/app/pricing">Plans & pricing</Link>}>
      <ol className="handoff plan-steps">
        <li><strong>1. Show India prices on your pricing page</strong><span>Read the published price list. Cache it; it only changes when you publish.</span>
          <div className="snippet"><div className="snippet-head"><span>Pricing page</span><CopyButton value={listSnippet} className="button small" /></div><pre><code>{listSnippet}</code></pre></div></li>
        <li><strong>2. Quote the plan the buyer picked</strong><span>Your server sends only the plan ID and where the buyer is. The price is exactly what you published; the request cannot change it.</span>
          <div className="snippet"><div className="snippet-head"><span>Your server</span><CopyButton value={quoteSnippet} className="button small" /></div><pre><code>{quoteSnippet}</code></pre></div></li>
        <li><strong>3. Verify before you charge</strong><span>Charge <code>checkout.amount</code> in INR only if <code>valid</code> is true.</span>
          <div className="snippet"><div className="snippet-head"><span>Your server, at checkout</span><CopyButton value={verifySnippet} className="button small" /></div><pre><code>{verifySnippet}</code></pre></div></li>
      </ol>
    </Panel>
    <RestrictDialog apiKey={restricting} path={path} onClose={() => setRestricting(null)} onSaved={() => void reloadKeys()} />
    <SecretDialog secret={secret} onClose={() => setSecret('')} audience="Share it securely with your developer; it cannot be recovered later." />
    {confirm.element}
  </>;
}
