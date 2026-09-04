import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { Card, Empty, ErrorNotice, PageHeader, Status } from '../components/Ui';

type ApiKey = { id: string; keyPrefix: string; mode: 'TEST' | 'LIVE'; status: 'ACTIVE' | 'REVOKED'; lastUsedAt: string | null; createdAt: string };
type Project = { id: string; name: string; status: 'ACTIVE' | 'ARCHIVED'; disabledByAdmin: boolean; monthlyRequestLimit: number; apiKeys: ApiKey[] };
type Organization = {
  id: string; name: string; accessStatus: 'PENDING' | 'APPROVED' | 'DISABLED' | 'REVOKED'; monthlyRequestLimit: number;
  memberships: { role: string; user: { name: string; email: string } }[]; projects: Project[];
  quota: { organization: { used: number; remaining: number; limit: number }; projects: { id: string; used: number; remaining: number; limit: number }[] };
};
type Overview = { adoption: { organizations: number; approvedOrganizations: number; activeProjects: number; activeKeys: number }; access: { pendingOrganizations: number; restrictedOrganizations: number } };

const actionLabels = { APPROVED: 'Approve', DISABLED: 'Disable', REVOKED: 'Revoke' } as const;

export function OwnerConsolePage() {
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [overview, setOverview] = useState<Overview>();
  const [error, setError] = useState('');
  const [busyPath, setBusyPath] = useState('');
  const [selectedOrganizationId, setSelectedOrganizationId] = useState<string | null>(null);

  const selectedOrganization = useMemo(
    () => selectedOrganizationId ? organizations.find((organization) => organization.id === selectedOrganizationId) : undefined,
    [organizations, selectedOrganizationId],
  );

  const refresh = async () => {
    setError('');
    const [summary, organizationList] = await Promise.allSettled([
      api<Overview>('/admin/overview'),
      api<Organization[]>('/admin/organizations'),
    ]);
    if (summary.status === 'fulfilled') setOverview(summary.value);
    if (organizationList.status === 'fulfilled') setOrganizations(organizationList.value);
    const failures = [summary, organizationList].filter((result): result is PromiseRejectedResult => result.status === 'rejected');
    if (failures.length) setError(failures[0].reason instanceof Error ? failures[0].reason.message : 'Unable to load some owner controls.');
  };

  useEffect(() => { void refresh(); }, []);

  const perform = async (label: string, path: string, body?: object, method = 'POST') => {
    if (!window.confirm(`${label}? This takes effect immediately.`)) return;
    try {
      setError(''); setBusyPath(path);
      await api(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Action failed.');
    } finally {
      setBusyPath('');
    }
  };

  const setQuota = (label: string, path: string, currentLimit: number) => {
    const value = window.prompt(`${label} monthly successful-operation quota`, String(currentLimit));
    if (value === null) return;
    const monthlyRequestLimit = Number(value);
    if (!Number.isInteger(monthlyRequestLimit) || monthlyRequestLimit < 0 || monthlyRequestLimit > 10_000_000) {
      setError('Quota must be a whole number between 0 and 10,000,000.'); return;
    }
    void perform(`Set ${label} quota to ${monthlyRequestLimit.toLocaleString()}`, path, { monthlyRequestLimit }, 'PATCH');
  };

  const metricCards = [
    ['Pending access', overview?.access.pendingOrganizations],
    ['Approved organizations', overview?.adoption.approvedOrganizations],
    ['Active projects', overview?.adoption.activeProjects],
    ['Active API keys', overview?.adoption.activeKeys],
  ];

  return <main className="main owner-console">
    <PageHeader title="Owner Console" description="Approve Early Access, set durable monthly quotas, and stop a project or key immediately." action={<a className="button" href="/app">Client dashboard</a>} />
    {error && <ErrorNotice message={error} />}
    <div className="metric-grid">{metricCards.map(([label, value]) => <Card key={String(label)}><small>{label}</small><strong className="metric">{value ?? '—'}</strong></Card>)}</div>

    <Card>
      <div className="row between owner-section-heading"><div><h2>Customer access</h2><p className="muted">Approval enables the organization owner to create project-scoped TEST and LIVE keys. Disabling stops all API use; revoking also permanently revokes active keys.</p></div><button className="button" disabled={Boolean(busyPath)} onClick={() => void refresh()}>Refresh</button></div>
      {organizations.length === 0 ? <Empty>No access requests yet. New signup organizations will appear here.</Empty> : <div className="table-wrap"><table><thead><tr><th>Organization</th><th>Owner</th><th>Access</th><th>Quota</th><th>Usage</th><th>Controls</th></tr></thead><tbody>{organizations.map((organization) => {
        const owner = organization.memberships.find((membership) => membership.role === 'OWNER')?.user;
        const open = selectedOrganization?.id === organization.id;
        return <tr key={organization.id} className={open ? 'selected-row' : undefined}>
          <td><button className="owner-org-button" onClick={() => setSelectedOrganizationId(organization.id)}><strong>{organization.name}</strong><small>Manage {organization.projects.length} project{organization.projects.length === 1 ? '' : 's'} →</small></button></td>
          <td>{owner ? <><strong>{owner.name}</strong><small>{owner.email}</small></> : '—'}</td>
          <td><Status value={organization.accessStatus} /></td>
          <td><strong>{organization.monthlyRequestLimit.toLocaleString()}</strong><small>per month</small><button className="text-button" disabled={Boolean(busyPath)} onClick={() => setQuota(organization.name, `/admin/organizations/${organization.id}/quota`, organization.monthlyRequestLimit)}>Adjust</button></td>
          <td><strong>{organization.quota.organization.used.toLocaleString()} used</strong><small>{organization.quota.organization.remaining.toLocaleString()} remaining</small></td>
          <td><div className="owner-actions">
            {(['APPROVED', 'DISABLED', 'REVOKED'] as const).map((status) => <button key={status} className={status === 'APPROVED' ? 'text-button' : 'text-button danger'} disabled={Boolean(busyPath) || organization.accessStatus === status} onClick={() => void perform(`${actionLabels[status]} ${organization.name}`, `/admin/organizations/${organization.id}/access`, { status })}>{actionLabels[status]}</button>)}
          </div></td>
        </tr>;
      })}</tbody></table></div>}
    </Card>

    {selectedOrganization && <Card className="owner-detail-card">
      <div className="row between owner-section-heading"><div><span className="eyebrow">Selected customer</span><h2>{selectedOrganization.name}</h2><p className="muted">Control each project independently. Key values are never displayed again; revoke a specific credential if it is no longer trusted.</p></div><button className="button ghost" onClick={() => setSelectedOrganizationId(null)}>Close</button></div>
      {selectedOrganization.projects.length === 0 ? <Empty>This customer has not created a project yet. After approval, their workspace owner can create one and issue keys.</Empty> : <div className="project-admin-list">{selectedOrganization.projects.map((project) => {
        const quota = selectedOrganization.quota.projects.find((entry) => entry.id === project.id);
        const projectPath = `/admin/organizations/${selectedOrganization.id}/projects/${project.id}`;
        return <section className="project-admin-card" key={project.id}>
          <div className="row between"><div><h3>{project.name}</h3><div className="row"><Status value={project.disabledByAdmin ? 'DISABLED' : project.status} /><small>{project.monthlyRequestLimit.toLocaleString()} operations/month</small></div></div><div className="owner-actions"><button className="text-button" disabled={Boolean(busyPath)} onClick={() => setQuota(project.name, `${projectPath}/quota`, project.monthlyRequestLimit)}>Adjust quota</button><button className={project.disabledByAdmin ? 'text-button' : 'text-button danger'} disabled={Boolean(busyPath)} onClick={() => void perform(`${project.disabledByAdmin ? 'Enable' : 'Disable'} ${project.name}`, `${projectPath}/access`, { status: project.disabledByAdmin ? 'ACTIVE' : 'ARCHIVED' })}>{project.disabledByAdmin ? 'Enable project' : 'Disable project'}</button></div></div>
          <div className="project-admin-meta"><span><b>{quota?.used ?? 0}</b> used</span><span><b>{quota?.remaining ?? project.monthlyRequestLimit}</b> remaining</span><span><b>{project.apiKeys.filter((key) => key.status === 'ACTIVE').length}</b> active keys</span></div>
          {project.apiKeys.length ? <div className="key-admin-list">{project.apiKeys.map((key) => <div key={key.id} className="key-admin-row"><div><code>{key.keyPrefix}…</code><small>Created {new Date(key.createdAt).toLocaleDateString()} · {key.lastUsedAt ? `last used ${new Date(key.lastUsedAt).toLocaleString()}` : 'never used'}</small></div><div className="row"><Status value={key.mode} /><Status value={key.status} />{key.status === 'ACTIVE' && <button className="text-button danger" disabled={Boolean(busyPath)} onClick={() => void perform(`Revoke ${key.keyPrefix}…`, `${projectPath}/api-keys/${key.id}/revoke`)}>Revoke key</button>}</div></div>)}</div> : <p className="muted project-empty">No API keys exist for this project yet.</p>}
        </section>;
      })}</div>}
    </Card>}
  </main>;
}
