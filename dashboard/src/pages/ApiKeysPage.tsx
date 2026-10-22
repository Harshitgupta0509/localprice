import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { KeyRound } from 'lucide-react';
import { api } from '../api';
import { useDashboard } from '../components/DashboardLayout';
import { Badge, CopyButton, EmptyState, Notice, PageHeader, Panel, SecretDialog, Skeleton, errorMessage, formatDate, formatDateTime, useConfirm } from '../components/Ui';

type Key = { id: string; maskedKey: string; mode: 'TEST' | 'LIVE'; status: string; createdAt: string; lastUsedAt: string | null };
type CreatedKey = Key & { key: string };

export function ApiKeysPage() {
  const { organization, projects, canManage } = useDashboard();
  const [selection, setSelection] = useState('');
  const projectId = projects.find((project) => project.id === selection)?.id ?? projects[0]?.id ?? '';
  const [keys, setKeys] = useState<Key[]>([]);
  const [secret, setSecret] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const confirm = useConfirm();
  const path = `/organizations/${organization.id}/projects/${projectId}/api-keys`;
  const approved = organization.accessStatus === 'APPROVED';
  const baseUrl = `${window.location.origin}/v1`;

  useEffect(() => {
    let active = true;
    setKeys([]); setError(''); setSecret('');
    if (!projectId) { setLoading(false); return; }
    setLoading(true);
    void api<Key[]>(path).then((result) => { if (active) setKeys(result); })
      .catch((cause) => { if (active) setError(errorMessage(cause, 'Unable to load API keys.')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [path, projectId]);

  const mutate = async (operation: 'create' | 'revoke' | 'rotate', key?: Key, mode?: 'TEST' | 'LIVE') => {
    setBusy(true); setError('');
    try {
      const result = await api<CreatedKey | Key>(operation === 'create' ? path : `${path}/${key!.id}/${operation}`, {
        method: 'POST', ...(mode ? { body: JSON.stringify({ mode }) } : {}),
      });
      if ('key' in result) setSecret(result.key);
      setKeys(await api<Key[]>(path));
    } catch (cause) { setError(errorMessage(cause, 'Unable to update the API key.')); }
    finally { setBusy(false); }
  };
  const ask = (operation: 'revoke' | 'rotate', key: Key) => confirm.ask({
    title: operation === 'revoke' ? 'Revoke this key?' : 'Replace this key?',
    body: <p>{operation === 'revoke' ? 'Requests using' : 'A new key is created and'} <code>{key.maskedKey}</code> {operation === 'revoke' ? 'will be rejected immediately. This cannot be undone.' : 'stops working immediately. Update your backend with the new key right away.'}</p>,
    confirmLabel: operation === 'revoke' ? 'Revoke key' : 'Replace key', danger: true,
    run: () => mutate(operation, key),
  });

  if (!projects.length) return <>
    <PageHeader title="API keys" description="Keys let your backend call LocalPrice." />
    <Panel><EmptyState icon={KeyRound} title="Create a project first" action={<Link className="button primary" to="/app/projects">Create project</Link>}>Keys belong to a project, so each product has its own.</EmptyState></Panel>
  </>;

  return <>
    <PageHeader title="API keys" description="TEST keys are for development, LIVE keys for real customers. Both count toward the same free quota."
      actions={canManage && approved && <>
        <button className="button" disabled={busy || loading} onClick={() => void mutate('create', undefined, 'TEST')}>New TEST key</button>
        <button className="button primary" disabled={busy || loading} onClick={() => void mutate('create', undefined, 'LIVE')}>New LIVE key</button>
      </>} />
    {error && <Notice tone="bad">{error}</Notice>}
    {!approved && <Notice tone="warn" title="Keys unlock after approval">You can still create projects and set pricing rules now.</Notice>}
    <div className="toolbar">
      <label className="field inline">Project<select value={projectId} disabled={busy} onChange={(event) => setSelection(event.target.value)}>{projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select></label>
    </div>
    <Panel flush>
      {loading ? <Skeleton rows={3} /> : keys.length ? <div className="table-wrap"><table>
        <thead><tr><th>Key</th><th>Mode</th><th>Status</th><th>Created</th><th>Last used</th><th><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>{keys.map((key) => <tr key={key.id} className={key.status !== 'ACTIVE' ? 'muted-row' : undefined}>
          <td><code>{key.maskedKey}</code></td>
          <td><Badge value={key.mode} /></td>
          <td><Badge value={key.status} /></td>
          <td>{formatDate(key.createdAt)}</td>
          <td>{key.lastUsedAt ? formatDateTime(key.lastUsedAt) : <span className="muted">Never</span>}</td>
          <td className="row-actions">{canManage && key.status === 'ACTIVE' && <>
            <button className="text-link" disabled={!approved || busy} onClick={() => ask('rotate', key)}>Replace</button>
            <button className="text-link danger" disabled={busy} onClick={() => ask('revoke', key)}>Revoke</button>
          </>}</td>
        </tr>)}</tbody>
      </table></div> : <EmptyState icon={KeyRound} title={error ? 'Keys could not be loaded' : 'No keys for this project yet'}>{approved ? 'Create a TEST key to start integrating.' : 'Keys can be created once your workspace is approved.'}</EmptyState>}
    </Panel>

    <Panel title="Hand-off to your developer" description="Everything they need to integrate, in one place.">
      <ol className="handoff">
        <li><strong>The API key</strong><span>Share it through a password manager or secret store, never in chat or email. Full keys are only shown once, when created.</span></li>
        <li><strong>The API base URL</strong><span className="copy-line"><code>{baseUrl}</code><CopyButton value={baseUrl} className="button small" /></span></li>
        <li><strong>The integration guide</strong><span><a className="text-link" href="/docs/#quickstart" target="_blank" rel="noreferrer">Quick start</a>: create a quote, show the INR price, then verify the quote on the server before checkout.</span></li>
      </ol>
    </Panel>
    <SecretDialog secret={secret} onClose={() => setSecret('')} audience="Share it securely with your developer; it cannot be recovered later." />
    {confirm.element}
  </>;
}
