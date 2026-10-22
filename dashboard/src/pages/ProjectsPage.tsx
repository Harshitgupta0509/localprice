import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { FolderKanban, Plus } from 'lucide-react';
import { api } from '../api';
import { useDashboard } from '../components/DashboardLayout';
import { Badge, EmptyState, Notice, PageHeader, Panel, errorMessage, formatDate, formatNumber, useConfirm } from '../components/Ui';

export function ProjectsPage() {
  const { organization, projects, canManage, refreshProjects } = useDashboard();
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const confirm = useConfirm();

  const create = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true); setError('');
    try {
      await api(`/organizations/${organization.id}/projects`, { method: 'POST', body: JSON.stringify({ name: String(new FormData(form).get('name')).trim() }) });
      form.reset(); setCreating(false); await refreshProjects();
    } catch (cause) { setError(errorMessage(cause, 'Unable to create the project.')); }
    finally { setBusy(false); }
  };
  const setStatus = (id: string, name: string, status: 'ACTIVE' | 'ARCHIVED') => confirm.ask({
    title: status === 'ARCHIVED' ? `Archive ${name}?` : `Restore ${name}?`,
    body: status === 'ARCHIVED' ? <p>Requests with this project's keys will be rejected until it is restored. Quotes and history are kept.</p> : <p>Its active keys will work again immediately.</p>,
    confirmLabel: status === 'ARCHIVED' ? 'Archive project' : 'Restore project', danger: status === 'ARCHIVED',
    run: async () => {
      try { setError(''); await api(`/organizations/${organization.id}/projects/${id}`, { method: 'PATCH', body: JSON.stringify({ status }) }); await refreshProjects(); }
      catch (cause) { setError(errorMessage(cause, 'Unable to update the project.')); }
    },
  });

  return <>
    <PageHeader title="Projects" description="A project is one product or app. Each has its own API keys, pricing rules and quota."
      actions={canManage && !creating && <button className="button primary" onClick={() => setCreating(true)}><Plus size={16} aria-hidden="true" />New project</button>} />
    {error && <Notice tone="bad">{error}</Notice>}
    {creating && <Panel title="New project">
      <form className="inline-form" onSubmit={(event) => void create(event)}>
        <label className="field grow">Project name<input name="name" placeholder="e.g. Acme Pro web checkout" autoFocus required minLength={2} maxLength={160} /></label>
        <button className="button primary" disabled={busy}>{busy ? 'Creating…' : 'Create project'}</button>
        <button type="button" className="button" onClick={() => setCreating(false)}>Cancel</button>
      </form>
    </Panel>}
    <Panel flush>
      {projects.length ? <div className="table-wrap"><table>
        <thead><tr><th>Project</th><th>Status</th><th className="right">API keys</th><th className="right">Quotes</th><th>Created</th><th><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>{projects.map((project) => <tr key={project.id}>
          <td><strong>{project.name}</strong></td>
          <td><Badge value={project.status} /></td>
          <td className="right num">{formatNumber(project._count?.apiKeys ?? 0)}</td>
          <td className="right num">{formatNumber(project._count?.quotes ?? 0)}</td>
          <td>{formatDate(project.createdAt)}</td>
          <td className="row-actions">
            <Link className="text-link" to="/app/api-keys">Keys</Link>
            <Link className="text-link" to="/app/pricing-rules">Rules</Link>
            {canManage && <button className={`text-link ${project.status === 'ACTIVE' ? 'danger' : ''}`} onClick={() => setStatus(project.id, project.name, project.status === 'ACTIVE' ? 'ARCHIVED' : 'ACTIVE')}>{project.status === 'ACTIVE' ? 'Archive' : 'Restore'}</button>}
          </td>
        </tr>)}</tbody>
      </table></div> : <EmptyState icon={FolderKanban} title="No projects yet" action={canManage && <button className="button primary" onClick={() => setCreating(true)}>Create your first project</button>}>
        Create one project per product you sell. You can set it up while your access request is reviewed.
      </EmptyState>}
    </Panel>
    {confirm.element}
  </>;
}
