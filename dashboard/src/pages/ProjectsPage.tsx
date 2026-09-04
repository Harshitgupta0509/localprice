import { useState, type FormEvent } from 'react';
import { api, DashboardApiError } from '../api';
import { useDashboard } from '../components/DashboardLayout';
import { Card, Empty, ErrorNotice, PageHeader, Status } from '../components/Ui';

export function ProjectsPage() {
  const { organization, projects, canManage, refreshProjects } = useDashboard();
  const [creating, setCreating] = useState(false); const [error, setError] = useState('');
  const create = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const name = String(new FormData(event.currentTarget).get('name')); setError('');
    try { await api(`/organizations/${organization.id}/projects`, { method: 'POST', body: JSON.stringify({ name }) }); setCreating(false); await refreshProjects(); }
    catch (cause) { setError(cause instanceof DashboardApiError ? cause.message : 'Unable to create project.'); }
  };
  const toggle = async (id: string, status: string) => { try { setError(''); await api(`/organizations/${organization.id}/projects/${id}`, { method: 'PATCH', body: JSON.stringify({ status: status === 'ACTIVE' ? 'ARCHIVED' : 'ACTIVE' }) }); await refreshProjects(); } catch (cause) { setError(cause instanceof DashboardApiError ? cause.message : 'Unable to update the project.'); } };
  return <><PageHeader title="Projects" description="Separate products, environments, API keys, rules, and usage." action={canManage && <button className="button primary" onClick={() => setCreating(true)}>+ New project</button>} />{error && <ErrorNotice message={error} />}{creating && <Card><form className="inline-form" onSubmit={create}><input name="name" placeholder="Project name" autoFocus required minLength={2} /><button className="button primary">Create project</button><button type="button" className="button ghost" onClick={() => setCreating(false)}>Cancel</button></form></Card>}<div className="card-grid">{projects.length ? projects.map((project) => <Card key={project.id}><div className="row between"><div className="project-icon">{project.name.slice(0, 2).toUpperCase()}</div><Status value={project.status} /></div><h2>{project.name}</h2><p className="muted">Created {new Date(project.createdAt).toLocaleDateString()}</p><div className="mini-stats"><span><b>{project._count?.apiKeys ?? 0}</b> API keys</span><span><b>{project._count?.quotes ?? 0}</b> quotes</span></div>{canManage && <button className="button ghost wide" onClick={() => void toggle(project.id, project.status)}>{project.status === 'ACTIVE' ? 'Archive project' : 'Restore project'}</button>}</Card>) : <Empty>Create your first project to generate an API key.</Empty>}</div></>;
}
