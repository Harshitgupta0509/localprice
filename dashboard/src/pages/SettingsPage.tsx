import { useEffect, useState, type FormEvent } from 'react';
import { History } from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../auth';
import { useDashboard } from '../components/DashboardLayout';
import { Badge, EmptyState, Notice, PageHeader, Panel, Skeleton, errorMessage, formatDateTime } from '../components/Ui';

type Activity = { id: string; action: string; resourceType: string; resourceId: string; createdAt: string };
type Member = { id: string; name: string; email: string; role: string };
const roleHelp: Record<string, string> = { OWNER: 'Everything, including adding members', ADMIN: 'Projects, keys and pricing rules', MEMBER: 'Read-only access' };
const sentence = (action: string) => action.replaceAll('_', ' ').toLowerCase().replace(/^\w/, (letter) => letter.toUpperCase());

export function SettingsPage() {
  const { organization, canManage } = useDashboard();
  const { refresh } = useAuth();
  const [activity, setActivity] = useState<Activity[]>();
  const [members, setMembers] = useState<Member[]>();
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const loadMembers = () => api<Member[]>(`/organizations/${organization.id}/members`).then(setMembers);
  useEffect(() => {
    setActivity(undefined); setMembers(undefined);
    void api<Activity[]>(`/organizations/${organization.id}/activity`).then(setActivity).catch(() => setActivity([]));
    void loadMembers().catch(() => setMembers([]));
  }, [organization.id]);

  const run = async (key: string, action: () => Promise<unknown>, success: string, failure: string) => {
    setBusy(key); setError(''); setMessage('');
    try { await action(); setMessage(success); } catch (cause) { setError(errorMessage(cause, failure)); } finally { setBusy(''); }
  };
  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get('name')).trim();
    void run('name', async () => { await api(`/organizations/${organization.id}`, { method: 'PATCH', body: JSON.stringify({ name }) }); await refresh(); }, 'Workspace name saved.', 'Unable to save the workspace name.');
  };
  const addMember = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    void run('member', async () => { await api(`/organizations/${organization.id}/members`, { method: 'POST', body: JSON.stringify(data) }); form.reset(); await loadMembers(); }, 'Member added.', 'Unable to add this member.');
  };

  return <>
    <PageHeader title="Team & settings" description="Your workspace name, who can access it, and a record of changes." />
    {error && <Notice tone="bad">{error}</Notice>}
    {message && <Notice tone="ok">{message}</Notice>}
    <div className="grid-2">
      <Panel title="Workspace">
        <form className="form" onSubmit={save}>
          <label className="field">Workspace name<input name="name" defaultValue={organization.name} disabled={!canManage} required minLength={2} maxLength={160} /></label>
          <div className="field"><span>Your role</span><span className="role-line"><Badge value={organization.role} tone="accent" /><small>{roleHelp[organization.role]}</small></span></div>
          {canManage && <div><button className="button primary" disabled={busy === 'name'}>{busy === 'name' ? 'Saving…' : 'Save'}</button></div>}
        </form>
      </Panel>
      <Panel title="Security">
        <ul className="plain-list">
          <li>Dashboard sessions use HttpOnly cookies with CSRF protection on every change.</li>
          <li>API keys are stored hashed. The full key is shown once, when it is created.</li>
          <li>Every request is checked against your workspace before any data is returned.</li>
        </ul>
      </Panel>
    </div>

    <Panel title="Members" description="Members need a LocalPrice account first. Ask them to sign up, then add their email here." flush>
      {organization.role === 'OWNER' && <form className="inline-form pad" onSubmit={addMember}>
        <label className="field grow">Email<input name="email" type="email" placeholder="teammate@company.com" required /></label>
        <label className="field">Role<select name="role" defaultValue="MEMBER"><option value="MEMBER">Member (read-only)</option><option value="ADMIN">Admin</option></select></label>
        <button className="button primary" disabled={busy === 'member'}>{busy === 'member' ? 'Adding…' : 'Add member'}</button>
      </form>}
      {!members ? <Skeleton rows={2} /> : <ul className="people">{members.map((member) => <li key={member.id}>
        <span className="avatar" aria-hidden="true">{member.name.slice(0, 1).toUpperCase()}</span>
        <span><strong>{member.name}</strong><small>{member.email}</small></span>
        <Badge value={member.role} tone={member.role === 'OWNER' ? 'accent' : 'neutral'} />
      </li>)}</ul>}
    </Panel>

    <Panel title="Audit log" description="Changes to projects, keys, rules and members." flush>
      {!activity ? <Skeleton rows={3} /> : activity.length ? <ul className="activity">{activity.map((event) => <li key={event.id}>
        <span className="activity-dot" aria-hidden="true" /><span><strong>{sentence(event.action)}</strong><small>{event.resourceType.toLowerCase()}</small></span><time>{formatDateTime(event.createdAt)}</time>
      </li>)}</ul> : <EmptyState icon={History} title="Nothing recorded yet" />}
    </Panel>
  </>;
}
