import { useEffect, useMemo, useState } from 'react';
import { api, DashboardApiError } from '../api';
import { useAuth } from '../auth';
import { Card, Empty, ErrorNotice, Status } from '../components/Ui';

type AccessStatus = 'PENDING' | 'APPROVED' | 'DISABLED' | 'REVOKED';
type ApiKey = { id: string; keyPrefix: string; mode: 'TEST' | 'LIVE'; status: 'ACTIVE' | 'REVOKED'; lastUsedAt: string | null; createdAt: string };
type Project = { id: string; name: string; status: 'ACTIVE' | 'ARCHIVED'; disabledByAdmin: boolean; monthlyRequestLimit: number; apiKeys: ApiKey[] };
type OrganizationSummary = {
  id: string; name: string; accessStatus: AccessStatus; monthlyRequestLimit: number; createdAt: string; projectCount: number;
  memberships: { role: string; user: { name: string; email: string } }[];
};
type Organization = OrganizationSummary & {
  accessRequestedAt: string | null; projects: Project[];
  quota: { organization: { used: number; remaining: number; limit: number }; projects: { id: string; used: number; remaining: number; limit: number }[] };
};
type Overview = { adoption: { organizations: number; approvedOrganizations: number; activeProjects: number; activeKeys: number }; access: { pendingOrganizations: number; restrictedOrganizations: number } };
type Filter = 'ALL' | AccessStatus;

const filters: Filter[] = ['ALL', 'PENDING', 'APPROVED', 'DISABLED', 'REVOKED'];

export function OwnerConsolePage() {
  const { user, logout } = useAuth();
  const [organizations, setOrganizations] = useState<OrganizationSummary[]>([]);
  const [overview, setOverview] = useState<Overview>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyPath, setBusyPath] = useState('');
  const [filter, setFilter] = useState<Filter>('PENDING');
  const [selectedOrganizationId, setSelectedOrganizationId] = useState<string | null>(null);
  const [selectedOrganization, setSelectedOrganization] = useState<Organization>();
  const [detailLoading, setDetailLoading] = useState(false);
  const [secret, setSecret] = useState('');
  const [notice, setNotice] = useState('');
  const [listFailed, setListFailed] = useState(false);

  const visibleOrganizations = useMemo(() => {
    const matches = filter === 'ALL' ? organizations : organizations.filter((organization) => organization.accessStatus === filter);
    return [...matches].sort((left, right) => {
      return new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime();
    });
  }, [organizations, filter]);

  const loadOrganization = async (organizationId: string) => {
    setSelectedOrganizationId(organizationId); setDetailLoading(true); setError('');
    try { setSelectedOrganization(await api<Organization>(`/admin/organizations/${organizationId}`)); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to load customer workspace.'); setSelectedOrganization(undefined); }
    finally { setDetailLoading(false); }
  };

  const refresh = async () => {
    setError('');
    setLoading(true);
    const [summary, organizationList] = await Promise.allSettled([api<Overview>('/admin/overview'), api<OrganizationSummary[]>('/admin/organizations')]);
    if (summary.status === 'fulfilled') setOverview(summary.value);
    setListFailed(organizationList.status === 'rejected');
    if (organizationList.status === 'fulfilled') setOrganizations(organizationList.value);
    const failure = organizationList.status === 'rejected' ? organizationList.reason : summary.status === 'rejected' ? summary.reason : null;
    if (failure) setError(failure instanceof DashboardApiError ? `${failure.message} (${failure.code}${failure.requestId ? ` · ${failure.requestId}` : ''})` : failure instanceof Error ? failure.message : 'Unable to load some owner controls.');
    setLoading(false);
  };

  useEffect(() => { void refresh(); }, []);

  const perform = async (label: string, path: string, body?: object, method = 'POST') => {
    if (!window.confirm(`${label}? This change takes effect immediately.`)) return;
    try {
      setError(''); setNotice(''); setBusyPath(path);
      await api(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
      const approved = body && 'status' in body && body.status === 'APPROVED';
      setNotice(approved ? 'Access approved. The client can now create an API key. You can also create one below and share it securely.' : `${label}: saved successfully.`);
      if (approved) setFilter('APPROVED');
      await refresh();
      if (approved) await loadOrganization(path.split('/')[3]);
      else if (selectedOrganizationId) await loadOrganization(selectedOrganizationId);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Action failed.'); }
    finally { setBusyPath(''); }
  };

  const createKey = async (organizationId: string, projectId: string, mode: 'TEST' | 'LIVE') => {
    const path = `/admin/organizations/${organizationId}/projects/${projectId}/api-keys`;
    try {
      setError(''); setBusyPath(path);
      const result = await api<{ key: string }>(path, { method: 'POST', body: JSON.stringify({ mode }) });
      setSecret(result.key);
      await loadOrganization(organizationId);
      await refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to create API key.'); }
    finally { setBusyPath(''); }
  };

  const setQuota = (label: string, path: string, currentLimit: number) => {
    const value = window.prompt(`${label} monthly successful-operation quota`, String(currentLimit));
    if (value === null) return;
    const monthlyRequestLimit = Number(value);
    if (!Number.isInteger(monthlyRequestLimit) || monthlyRequestLimit < 1 || monthlyRequestLimit > 10_000_000) {
      setError('Quota must be a whole number between 1 and 10,000,000.'); return;
    }
    void perform(`Set ${label} quota to ${monthlyRequestLimit.toLocaleString()}`, path, { monthlyRequestLimit }, 'PATCH');
  };

  const metricCards = [
    ['Review queue', overview?.access.pendingOrganizations, 'Awaiting a decision'],
    ['Approved', overview?.adoption.approvedOrganizations, 'Organizations with access'],
    ['Active projects', overview?.adoption.activeProjects, 'Across all customers'],
    ['Active keys', overview?.adoption.activeKeys, 'Immediately revocable'],
  ];

  return <div className="owner-shell">
    <header className="owner-topbar">
      <div className="brand"><span className="brand-mark">L</span><span>LocalPrice</span><span className="owner-badge">OWNER</span></div>
      <div className="owner-account"><div><strong>{user?.name}</strong><small>{user?.email}</small></div><button className="button" onClick={() => void logout().then(() => { window.location.href = '/owner/login'; })}>Log out</button></div>
    </header>
    <main className="main owner-console">
      <div className="owner-hero"><div><span className="eyebrow">Platform administration</span><h1>Early Access control center</h1><p>Review customer applications, assign safe quotas, and stop organization, project, or key access immediately.</p></div><button className="button owner-refresh" disabled={loading || Boolean(busyPath)} onClick={() => void refresh()}>{loading ? 'Refreshing…' : 'Refresh data'}</button></div>
      {error && <div className="owner-error"><ErrorNotice message={error} /><button className="text-button" onClick={() => void refresh()}>Try again</button></div>}
      {notice && <Card><p role="status">{notice}</p></Card>}
      <div className="metric-grid owner-metrics">{metricCards.map(([label, value, note]) => <Card key={String(label)}><small>{label}</small><strong className="metric">{value ?? '—'}</strong><span>{note}</span></Card>)}</div>

      <Card className="owner-customer-card">
        <div className="owner-section-heading"><div><h2>Customer access</h2><p className="muted">New applications appear in the pending queue. Approval unlocks project-scoped API key creation.</p></div><div className="owner-filters" aria-label="Filter customer access">{filters.map((value) => <button key={value} className={filter === value ? 'filter-chip active' : 'filter-chip'} onClick={() => setFilter(value)}>{value === 'ALL' ? 'All customers' : value.toLowerCase()}</button>)}</div></div>
        {loading && organizations.length === 0 ? <div className="owner-loading"><span className="loader" />Loading customer requests…</div> : listFailed && organizations.length === 0 ? <Empty>Customer requests could not be loaded. Use Try again above; this does not mean the queue is empty.</Empty> : visibleOrganizations.length === 0 ? <Empty>{filter === 'PENDING' ? 'No pending access requests.' : filter === 'ALL' ? 'No customer workspaces yet.' : `No ${filter.toLowerCase()} organizations.`}</Empty> : <div className="table-wrap"><table className="owner-table"><thead><tr><th>Customer</th><th>Request</th><th>Status</th><th>Monthly quota</th><th>Projects</th><th>Decision</th></tr></thead><tbody>{visibleOrganizations.map((organization) => {
          const owner = organization.memberships.find((membership) => membership.role === 'OWNER')?.user;
          const open = selectedOrganizationId === organization.id;
          return <tr key={organization.id} className={open ? 'selected-row' : undefined}>
            <td><button className="owner-org-button" onClick={() => void loadOrganization(organization.id)}><strong>{organization.name}</strong><small>{owner?.name ?? 'Owner unavailable'} · {owner?.email ?? 'No email'}</small><small>Manage workspace →</small></button></td>
            <td><strong>{organization.accessStatus === 'PENDING' ? 'Awaiting review' : 'Reviewed'}</strong><small>Account created {new Date(organization.createdAt).toLocaleDateString()}</small></td>
            <td><Status value={organization.accessStatus} /></td>
            <td><strong>{organization.monthlyRequestLimit.toLocaleString()}</strong><small>successful operations</small><button className="text-button" disabled={Boolean(busyPath)} onClick={() => setQuota(organization.name, `/admin/organizations/${organization.id}/quota`, organization.monthlyRequestLimit)}>Adjust quota</button></td>
            <td><strong>{organization.projectCount.toLocaleString()} project{organization.projectCount === 1 ? '' : 's'}</strong><small>Open to manage keys</small></td>
            <td><div className="owner-actions">
              {organization.accessStatus !== 'APPROVED' && organization.accessStatus !== 'REVOKED' && <button className="button primary compact" disabled={Boolean(busyPath)} onClick={() => void perform(`Approve ${organization.name}`, `/admin/organizations/${organization.id}/access`, { status: 'APPROVED' })}>Approve</button>}
              {organization.accessStatus === 'APPROVED' && <button className="button compact" disabled={Boolean(busyPath)} onClick={() => void perform(`Disable ${organization.name}`, `/admin/organizations/${organization.id}/access`, { status: 'DISABLED' })}>Disable</button>}
              {organization.accessStatus !== 'REVOKED' && <button className="text-button danger" disabled={Boolean(busyPath)} onClick={() => void perform(`Revoke access for ${organization.name}`, `/admin/organizations/${organization.id}/access`, { status: 'REVOKED' })}>Revoke</button>}
            </div></td>
          </tr>;
        })}</tbody></table></div>}
      </Card>

      {detailLoading && <Card className="owner-detail-card"><div className="owner-loading"><span className="loader" />Loading customer workspace…</div></Card>}
      {selectedOrganization && !detailLoading && <Card className="owner-detail-card">
        <div className="row between owner-section-heading"><div><span className="eyebrow">Workspace controls</span><h2>{selectedOrganization.name}</h2><p className="muted">Approve the organization before creating keys. Newly generated secrets are shown only once.</p></div><button className="button ghost" onClick={() => { setSelectedOrganizationId(null); setSelectedOrganization(undefined); }}>Close</button></div>
        {selectedOrganization.projects.length === 0 ? <Empty>No project exists yet. The client can create one before or after approval.</Empty> : <div className="project-admin-list">{selectedOrganization.projects.map((project) => {
          const quota = selectedOrganization.quota.projects.find((entry) => entry.id === project.id);
          const projectPath = `/admin/organizations/${selectedOrganization.id}/projects/${project.id}`;
          return <section className="project-admin-card" key={project.id}>
            <div className="row between"><div><h3>{project.name}</h3><div className="row"><Status value={project.disabledByAdmin ? 'DISABLED' : project.status} /><small>{project.monthlyRequestLimit.toLocaleString()} operations/month</small></div></div><div className="owner-actions">{selectedOrganization.accessStatus === 'APPROVED' && project.status === 'ACTIVE' && !project.disabledByAdmin && <><button className="button compact" disabled={Boolean(busyPath)} onClick={() => void createKey(selectedOrganization.id, project.id, 'TEST')}>Create TEST key</button><button className="button primary compact" disabled={Boolean(busyPath)} onClick={() => void createKey(selectedOrganization.id, project.id, 'LIVE')}>Create LIVE key</button></>}<button className="text-button" disabled={Boolean(busyPath)} onClick={() => setQuota(project.name, `${projectPath}/quota`, project.monthlyRequestLimit)}>Adjust quota</button><button className={project.disabledByAdmin ? 'text-button' : 'text-button danger'} disabled={Boolean(busyPath)} onClick={() => void perform(`${project.disabledByAdmin ? 'Enable' : 'Disable'} ${project.name}`, `${projectPath}/access`, { status: project.disabledByAdmin ? 'ACTIVE' : 'ARCHIVED' })}>{project.disabledByAdmin ? 'Enable project' : 'Disable project'}</button></div></div>
            <div className="project-admin-meta"><span><b>{quota?.used ?? 0}</b> used</span><span><b>{quota?.remaining ?? project.monthlyRequestLimit}</b> remaining</span><span><b>{project.apiKeys.filter((key) => key.status === 'ACTIVE').length}</b> active keys</span></div>
            {project.apiKeys.length ? <div className="key-admin-list">{project.apiKeys.map((key) => <div key={key.id} className="key-admin-row"><div><code>{key.keyPrefix}…</code><small>Created {new Date(key.createdAt).toLocaleDateString()} · {key.lastUsedAt ? `last used ${new Date(key.lastUsedAt).toLocaleString()}` : 'never used'}</small></div><div className="row"><Status value={key.mode} /><Status value={key.status} />{key.status === 'ACTIVE' && <button className="text-button danger" disabled={Boolean(busyPath)} onClick={() => void perform(`Revoke ${key.keyPrefix}…`, `${projectPath}/api-keys/${key.id}/revoke`)}>Revoke key</button>}</div></div>)}</div> : <p className="muted project-empty">No API keys have been created for this project.</p>}
          </section>;
        })}</div>}
      </Card>}
      {secret && <div className="secret-modal"><Card><Status value="Shown once" /><h2>Copy the client API key now</h2><p>This secret cannot be recovered after this window is closed. Send it to the client through a secure channel.</p><code>{secret}</code><div className="row"><button className="button primary" onClick={() => void navigator.clipboard.writeText(secret)}>Copy API key</button><button className="button ghost" onClick={() => setSecret('')}>I have saved it</button></div></Card></div>}
    </main>
  </div>;
}
