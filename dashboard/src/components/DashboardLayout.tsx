import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth, type Organization } from '../auth';

export type Project = { id: string; name: string; status: 'ACTIVE' | 'ARCHIVED'; createdAt: string; pricingConfig?: unknown; _count?: { apiKeys: number; quotes: number } };
type DashboardContextValue = { organization: Organization; projects: Project[]; canManage: boolean; refreshProjects: () => Promise<void> };
const DashboardContext = createContext<DashboardContextValue | null>(null);
export const useDashboard = () => {
  const value = useContext(DashboardContext);
  if (!value) throw new Error('Dashboard layout is missing');
  return value;
};

function AccessNotice({ organization, refreshStatus }: { organization: Organization; refreshStatus: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const pending = organization.accessStatus === 'PENDING';
  const requested = Boolean(organization.accessRequestedAt);
  const requestApproval = async () => {
    try {
      setBusy(true); setMessage('');
      await api(`/organizations/${organization.id}/access-request`, { method: 'POST' });
      setMessage('Request received. The LocalPrice owner can now review your workspace.');
      await refreshStatus();
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'Unable to send the approval request.');
    } finally { setBusy(false); }
  };
  const checkStatus = async () => {
    try { setBusy(true); setMessage(''); await refreshStatus(); }
    catch { setMessage('Unable to refresh access status.'); }
    finally { setBusy(false); }
  };

  return <section className={`access-banner access-${organization.accessStatus.toLowerCase()}`} role="status">
    <div className="access-icon">{pending ? '⌛' : '!'}</div>
    <div><span className="eyebrow">Early Access</span><h2>{pending ? requested ? 'Application under review' : 'Request API access' : `Workspace ${organization.accessStatus.toLowerCase()}`}</h2>
      <p>{pending ? requested ? 'Your request is in the owner review queue. API keys unlock after approval and quota assignment.' : 'Submit your workspace for review. You can prepare a project while approval is pending.' : 'API requests and new key creation are unavailable. Contact LocalPrice support if you believe this is unexpected.'}</p>
      {message && <small className="access-message">{message}</small>}
    </div>
    <div className="access-actions">{pending && !requested && <button className="button primary" disabled={busy} onClick={() => void requestApproval()}>{busy ? 'Sending…' : 'Request approval'}</button>}<button className="button" disabled={busy} onClick={() => void checkStatus()}>Refresh status</button></div>
  </section>;
}

type QuotaCounter = { limit: number; used: number };
type QuotaSummary = { periodEnd: string; organization: QuotaCounter; projects: (QuotaCounter & { name: string })[] };

// Mirrors the server's 80% / 100% email notices so the limit is visible in-app too.
function QuotaNotice({ organizationId }: { organizationId: string }) {
  const [quota, setQuota] = useState<QuotaSummary>();
  useEffect(() => { api<QuotaSummary>(`/organizations/${organizationId}/quota`).then(setQuota).catch(() => setQuota(undefined)); }, [organizationId]);
  if (!quota) return null;
  const scopes = [{ label: 'Your workspace', ...quota.organization }, ...quota.projects.map(project => ({ ...project, label: `Project "${project.name}"` }))]
    .filter(scope => scope.limit > 0 && scope.used >= Math.ceil(scope.limit * 0.8))
    .sort((a, b) => b.used / b.limit - a.used / a.limit);
  const worst = scopes[0];
  if (!worst) return null;
  const exhausted = worst.used >= worst.limit;
  const percent = Math.min(100, Math.floor((worst.used / worst.limit) * 100));
  return <section className={`access-banner ${exhausted ? 'access-revoked' : ''}`} role={exhausted ? 'alert' : 'status'}>
    <div className="access-icon">{exhausted ? '!' : '↗'}</div>
    <div><span className="eyebrow">Free monthly quota</span>
      <h2>{exhausted ? `${worst.label} has reached its free limit` : `${worst.label} has used ${percent}% of its free limit`}</h2>
      <p>{worst.used.toLocaleString()} of {worst.limit.toLocaleString()} operations used. {exhausted ? 'Quote creation and verification return 429 QUOTA_EXCEEDED' : 'At the limit, quote creation and verification return 429 QUOTA_EXCEEDED'} until {new Date(quota.periodEnd).toLocaleString()}. Need more? Send us your use case through Feedback.</p>
    </div>
    <div className="access-actions"><Link className="button primary" to="/app/feedback">Request a higher limit</Link><Link className="button" to="/app/usage">View usage</Link></div>
  </section>;
}

const links = [
  ['/app', 'Overview', '⌂'], ['/app/projects', 'Projects', '▦'], ['/app/api-keys', 'API Keys', '⌘'],
  ['/app/pricing-rules', 'Pricing Rules', '◇'], ['/app/quotes', 'Quotes', '◎'], ['/app/usage', 'Usage & Analytics', '↗'], ['/app/feedback', 'Feedback', '◇'], ['/app/settings', 'Settings', '⚙'],
];

export function DashboardLayout() {
  const { user, organizations, logout, refresh } = useAuth();
  const navigate = useNavigate();
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState('');
  const signOut = async () => {
    setLoggingOut(true); setLogoutError('');
    try { await logout(); navigate('/login', { replace: true }); }
    catch { setLogoutError('Unable to log out. Please try again.'); }
    finally { setLoggingOut(false); }
  };
  const stored = localStorage.getItem('localprice_organization');
  const [organizationId, setOrganizationId] = useState(stored ?? organizations[0]?.id ?? '');
  const organization = organizations.find((item) => item.id === organizationId) ?? organizations[0];
  const [projects, setProjects] = useState<Project[]>([]);
  const refreshProjects = async () => {
    if (organization) setProjects(await api<Project[]>(`/organizations/${organization.id}/projects`));
  };
  useEffect(() => { if (organization) { localStorage.setItem('localprice_organization', organization.id); void refreshProjects(); } }, [organization?.id]);
  const context = useMemo(() => organization ? ({ organization, projects, canManage: organization.role !== 'MEMBER', refreshProjects }) : null, [organization, projects]);
  if (!organization || !context) return <div className="center-screen">No organization membership found.</div>;
  return <div className="shell">
    <aside className="sidebar">
      <div className="brand"><span className="brand-mark">L</span><span>LocalPrice</span></div>
      <div className="workspace-label">Workspace</div>
      <select className="workspace-select" value={organization.id} onChange={(event) => setOrganizationId(event.target.value)}>
        {organizations.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
      </select>
      <nav>{links.map(([path, label, icon]) => <NavLink key={path} to={path} end={path === '/app'} className={({ isActive }) => isActive ? 'nav-link active' : 'nav-link'}><span>{icon}</span>{label}</NavLink>)}</nav>
      <div className="workspace-label">Developers</div>
      <nav>
        <a className="nav-link" href="/docs" target="_blank" rel="noreferrer"><span>≡</span>Documentation</a>
        <a className="nav-link" href="/docs/#quickstart" target="_blank" rel="noreferrer"><span>⚡</span>API Quick Start</a>
        <a className="nav-link" href="/docs/#node-sdk" target="_blank" rel="noreferrer"><span>⌗</span>Node.js SDK</a>
      </nav>
      <div className="sidebar-foot"><div className="avatar">{user?.name.slice(0, 1).toUpperCase()}</div><div><strong>{user?.name}</strong><small>{user?.email}</small><button className="button" disabled={loggingOut} onClick={() => void signOut()}>{loggingOut ? 'Logging out…' : 'Log out / switch account'}</button>{logoutError && <small role="alert">{logoutError}</small>}</div></div>
    </aside>
    <main className="main">
      <div className="client-account-bar"><span>Signed in as <strong>{user?.email}</strong></span><button className="button" disabled={loggingOut} onClick={() => void signOut()}>{loggingOut ? 'Logging out…' : 'Log out / switch account'}</button></div>
      {logoutError && <p role="alert">{logoutError}</p>}
      <DashboardContext.Provider value={context}>{organization.accessStatus === 'APPROVED' && <QuotaNotice organizationId={organization.id} />}{organization.accessStatus !== 'APPROVED' ? <AccessNotice organization={organization} refreshStatus={refresh} /> : <section className="access-banner" role="status"><div><span className="eyebrow">API access approved</span><h2>Ready to integrate</h2><p>Create a project, generate an API key, and give your developer the key and integration guide.</p></div><div className="access-actions"><Link className="button primary" to={projects.length ? '/app/api-keys' : '/app/projects'}>{projects.length ? 'Create API key' : 'Create project'}</Link><a className="button" href="/docs/#quickstart">Integration guide</a></div></section>}<Outlet /></DashboardContext.Provider></main>
  </div>;
}
