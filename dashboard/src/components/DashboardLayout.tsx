import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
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

const links = [
  ['/app', 'Overview', '⌂'], ['/app/projects', 'Projects', '▦'], ['/app/api-keys', 'API Keys', '⌘'],
  ['/app/pricing-rules', 'Pricing Rules', '◇'], ['/app/quotes', 'Quotes', '◎'], ['/app/usage', 'Usage & Analytics', '↗'], ['/app/feedback', 'Feedback', '◇'], ['/app/settings', 'Settings', '⚙'],
];

export function DashboardLayout() {
  const { user, organizations, logout, isPlatformAdmin } = useAuth();
  const navigate = useNavigate();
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
      <nav>{links.map(([path, label, icon]) => <NavLink key={path} to={path} end={path === '/'} className={({ isActive }) => isActive ? 'nav-link active' : 'nav-link'}><span>{icon}</span>{label}</NavLink>)}</nav>
      <div className="workspace-label">Developers</div>
      <nav>
        <a className="nav-link" href="/docs" target="_blank" rel="noreferrer"><span>≡</span>Documentation</a>
        <a className="nav-link" href="/docs/guides/quick-start.md" target="_blank" rel="noreferrer"><span>⚡</span>API Quick Start</a>
        <a className="nav-link" href="/docs/guides/node-sdk.md" target="_blank" rel="noreferrer"><span>⌗</span>Node.js SDK</a>
      </nav>
      {isPlatformAdmin && <nav><NavLink to="/owner" className="nav-link"><span>◈</span>Owner Console</NavLink></nav>}
      <div className="sidebar-foot"><div className="avatar">{user?.name.slice(0, 1).toUpperCase()}</div><div><strong>{user?.name}</strong><small>{user?.email}</small></div><button className="icon-button" title="Log out" onClick={() => void logout().then(() => navigate('/login'))}>↪</button></div>
    </aside>
    <main className="main"><DashboardContext.Provider value={context}>{organization.accessStatus !== 'APPROVED' && <div className="notice" role="status"><strong>Early Access: {organization.accessStatus}</strong><p>You can configure your workspace, but API keys cannot be created or used until a LocalPrice administrator approves access.</p></div>}<Outlet /></DashboardContext.Provider></main>
  </div>;
}
