import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3, BookOpen, FlaskConical, FolderKanban, Gauge, KeyRound, LayoutDashboard, LogOut, Menu, MessageSquareText,
  ReceiptText, Settings2, SlidersHorizontal, X,
} from 'lucide-react';
import { api } from '../api';
import { useAuth, type Organization } from '../auth';
import { Badge, errorMessage, formatDateTime, formatNumber } from './Ui';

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
  const run = async (action: () => Promise<unknown>, success: string, failure: string) => {
    try { setBusy(true); setMessage(''); await action(); setMessage(success); }
    catch (cause) { setMessage(errorMessage(cause, failure)); }
    finally { setBusy(false); }
  };
  const title = pending ? requested ? 'Your access request is being reviewed' : 'Request API access to start integrating' : `Workspace access is ${organization.accessStatus.toLowerCase()}`;
  const body = pending
    ? requested
      ? `Submitted ${formatDateTime(organization.accessRequestedAt)}. We review each workspace by hand; API keys unlock as soon as it is approved. You can set up projects and pricing rules meanwhile.`
      : 'LocalPrice is in Early Access. Send your workspace for review; you can prepare projects and pricing rules while you wait.'
    : 'API requests and new keys are paused for this workspace. Contact LocalPrice support if this is unexpected.';
  return <section className={`banner ${pending ? 'warn' : 'bad'}`} role="status">
    <div><strong>{title}</strong><p>{body}</p>{message && <p className="banner-message">{message}</p>}</div>
    <div className="banner-actions">
      {pending && !requested && <button className="button primary" disabled={busy} onClick={() => void run(() => api(`/organizations/${organization.id}/access-request`, { method: 'POST' }).then(refreshStatus), 'Request sent. We will review it shortly.', 'Unable to send the request.')}>{busy ? 'Sending…' : 'Request access'}</button>}
      <button className="button" disabled={busy} onClick={() => void run(refreshStatus, 'Status is up to date.', 'Unable to refresh status.')}>Check status</button>
    </div>
  </section>;
}

type QuotaCounter = { limit: number; used: number };
type QuotaSummary = { periodEnd: string; organization: QuotaCounter; projects: (QuotaCounter & { name: string })[] };

// Mirrors the server's 80% / 100% email notices so the limit is visible in-app too.
function QuotaNotice({ organizationId }: { organizationId: string }) {
  const [quota, setQuota] = useState<QuotaSummary>();
  useEffect(() => { api<QuotaSummary>(`/organizations/${organizationId}/quota`).then(setQuota).catch(() => setQuota(undefined)); }, [organizationId]);
  if (!quota) return null;
  const worst = [{ label: 'Your workspace', ...quota.organization }, ...quota.projects.map(project => ({ ...project, label: `Project “${project.name}”` }))]
    .filter(scope => scope.limit > 0 && scope.used >= Math.ceil(scope.limit * 0.8))
    .sort((a, b) => b.used / b.limit - a.used / a.limit)[0];
  if (!worst) return null;
  const exhausted = worst.used >= worst.limit;
  return <section className={`banner ${exhausted ? 'bad' : 'warn'}`} role={exhausted ? 'alert' : 'status'}>
    <div>
      <strong>{exhausted ? `${worst.label} has reached its free monthly limit` : `${worst.label} has used ${Math.floor((worst.used / worst.limit) * 100)}% of its free monthly limit`}</strong>
      <p>{formatNumber(worst.used)} of {formatNumber(worst.limit)} operations used. {exhausted ? 'New quotes and verifications return 429 QUOTA_EXCEEDED' : 'At the limit, new quotes and verifications return 429 QUOTA_EXCEEDED'} until {formatDateTime(quota.periodEnd)}.</p>
    </div>
    <div className="banner-actions"><Link className="button primary" to="/app/feedback">Ask for a higher limit</Link><Link className="button" to="/app/usage">View usage</Link></div>
  </section>;
}

const navigation = [
  { group: 'Get started', items: [['/app', 'Overview', LayoutDashboard], ['/app/playground', 'Playground', FlaskConical]] },
  { group: 'Build', items: [['/app/projects', 'Projects', FolderKanban], ['/app/api-keys', 'API keys', KeyRound], ['/app/pricing-rules', 'Pricing rules', SlidersHorizontal]] },
  { group: 'Monitor', items: [['/app/quotes', 'Quotes', ReceiptText], ['/app/usage', 'Usage', BarChart3]] },
  { group: 'Workspace', items: [['/app/settings', 'Team & settings', Settings2], ['/app/feedback', 'Feedback', MessageSquareText]] },
] as const;

export function DashboardLayout() {
  const { user, organizations, logout, refresh } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState('');
  const stored = (() => { try { return localStorage.getItem('localprice_organization'); } catch { return null; } })();
  const [organizationId, setOrganizationId] = useState(stored ?? organizations[0]?.id ?? '');
  const organization = organizations.find((item) => item.id === organizationId) ?? organizations[0];
  const [projects, setProjects] = useState<Project[]>([]);
  const refreshProjects = async () => {
    if (organization) setProjects(await api<Project[]>(`/organizations/${organization.id}/projects`));
  };
  useEffect(() => {
    if (!organization) return;
    try { localStorage.setItem('localprice_organization', organization.id); } catch { /* private mode */ }
    void refreshProjects().catch(() => setProjects([]));
  }, [organization?.id]);
  useEffect(() => setMenuOpen(false), [location.pathname]);
  const context = useMemo(() => organization ? ({ organization, projects, canManage: organization.role !== 'MEMBER', refreshProjects }) : null, [organization, projects]);
  const signOut = async () => {
    setLoggingOut(true); setLogoutError('');
    try { await logout(); navigate('/login', { replace: true }); }
    catch { setLogoutError('Unable to log out. Please try again.'); }
    finally { setLoggingOut(false); }
  };
  if (!organization || !context) return <div className="center-screen">No workspace membership was found for this account.</div>;

  return <div className={`shell ${menuOpen ? 'menu-open' : ''}`}>
    <aside className="sidebar" aria-label="Workspace navigation">
      <div className="sidebar-top">
        <Link to="/app" className="brand"><span className="brand-mark">L</span>LocalPrice</Link>
        <button className="icon-button sidebar-close" aria-label="Close menu" onClick={() => setMenuOpen(false)}><X size={18} /></button>
      </div>
      <label className="workspace-switch">
        <span>Workspace</span>
        <select value={organization.id} onChange={(event) => setOrganizationId(event.target.value)}>
          {organizations.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
        </select>
        <span className="workspace-meta"><Badge value={organization.accessStatus}>{organization.accessStatus === 'APPROVED' ? 'Approved' : organization.accessStatus === 'PENDING' ? 'In review' : undefined}</Badge><span>{organization.role.toLowerCase()}</span></span>
      </label>
      <nav>
        {navigation.map(({ group, items }) => <div className="nav-group" key={group}>
          <span>{group}</span>
          {items.map(([path, label, Icon]) => <NavLink key={path} to={path} end={path === '/app'} className="nav-link"><Icon size={17} aria-hidden="true" />{label}</NavLink>)}
        </div>)}
      </nav>
      <div className="sidebar-foot">
        <a className="nav-link" href="/docs/" target="_blank" rel="noreferrer"><BookOpen size={17} aria-hidden="true" />Documentation</a>
        <a className="nav-link" href="/docs/#quickstart" target="_blank" rel="noreferrer"><Gauge size={17} aria-hidden="true" />Quick start</a>
      </div>
    </aside>
    <div className="sidebar-scrim" onClick={() => setMenuOpen(false)} aria-hidden="true" />
    <div className="workspace">
      <header className="topbar">
        <button className="icon-button menu-button" aria-label="Open menu" onClick={() => setMenuOpen(true)}><Menu size={20} /></button>
        <span className="topbar-org">{organization.name}</span>
        <div className="account">
          <span className="avatar" aria-hidden="true">{user?.name.slice(0, 1).toUpperCase()}</span>
          <span className="account-text"><strong>{user?.name}</strong><small>{user?.email}</small></span>
          <button className="button" disabled={loggingOut} onClick={() => void signOut()}><LogOut size={15} aria-hidden="true" />{loggingOut ? 'Signing out…' : 'Switch account'}</button>
        </div>
      </header>
      <main className="main" id="main">
        {logoutError && <p className="form-error" role="alert">{logoutError}</p>}
        <DashboardContext.Provider value={context}>
          {organization.accessStatus !== 'APPROVED' && <AccessNotice organization={organization} refreshStatus={refresh} />}
          {organization.accessStatus === 'APPROVED' && <QuotaNotice organizationId={organization.id} />}
          <Outlet />
        </DashboardContext.Provider>
      </main>
    </div>
  </div>;
}
