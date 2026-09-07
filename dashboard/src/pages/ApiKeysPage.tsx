import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useDashboard } from '../components/DashboardLayout';
import { Card, Empty, ErrorNotice, PageHeader, Status } from '../components/Ui';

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
  const [copied, setCopied] = useState(false);
  const path = `/organizations/${organization.id}/projects/${projectId}/api-keys`;
  const approved = organization.accessStatus === 'APPROVED';

  useEffect(() => {
    let active = true;
    setKeys([]); setError(''); setSecret(''); setCopied(false);
    if (!projectId) { setLoading(false); return; }
    setLoading(true);
    void api<Key[]>(path).then((result) => { if (active) setKeys(result); })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : 'Unable to load API keys.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [path, projectId]);

  const mutate = async (operation: 'create' | 'revoke' | 'rotate', key?: Key, mode?: 'TEST' | 'LIVE') => {
    if (busy) return;
    if (operation !== 'create' && !window.confirm(`${operation === 'revoke' ? 'Revoke' : 'Replace'} this key? Integrations using it will stop working immediately.`)) return;
    setBusy(true); setError(''); setCopied(false);
    try {
      const result = await api<CreatedKey | Key>(operation === 'create' ? path : `${path}/${key!.id}/${operation}`, {
        method: 'POST', ...(mode ? { body: JSON.stringify({ mode }) } : {}),
      });
      if ('key' in result) setSecret(result.key);
      setKeys(await api<Key[]>(path));
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to update API key.'); }
    finally { setBusy(false); }
  };

  const copy = async () => {
    try { await navigator.clipboard.writeText(secret); setCopied(true); }
    catch { setError('Clipboard unavailable. Select and copy the key manually.'); }
  };

  return <>
    <PageHeader title="API keys & integration" description="Choose a project, create a key, and share it securely with your developer." />
    {error && <ErrorNotice message={error} />}
    {!projects.length ? <Card><h2>Create your first project</h2><p>A project keeps its API keys and pricing settings together.</p><Link className="button primary" to="/app/projects">Create project</Link></Card> : <>
      <div className="toolbar"><label htmlFor="api-key-project">Project</label><select id="api-key-project" value={projectId} disabled={busy} onChange={(event) => setSelection(event.target.value)}>{projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select>
        {canManage && approved && <><button className="button" disabled={busy || loading} onClick={() => void mutate('create', undefined, 'TEST')}>Create TEST key</button><button className="button primary" disabled={busy || loading} onClick={() => void mutate('create', undefined, 'LIVE')}>Create LIVE key</button></>}
      </div>
      {!approved && <p role="status">Key creation becomes available after your workspace is approved.</p>}
      <Card>{loading ? <p role="status">Loading API keys…</p> : keys.length ? <div className="table-wrap"><table><thead><tr><th>Key</th><th>Mode</th><th>Status</th><th>Created</th><th>Last used</th><th>Actions</th></tr></thead><tbody>{keys.map((key) => <tr key={key.id}><td><code>{key.maskedKey}</code></td><td><Status value={key.mode} /></td><td><Status value={key.status} /></td><td>{new Date(key.createdAt).toLocaleDateString()}</td><td>{key.lastUsedAt ? new Date(key.lastUsedAt).toLocaleString() : 'Never'}</td><td>{canManage && key.status === 'ACTIVE' && <div className="row"><button className="text-button" disabled={!approved || busy} onClick={() => void mutate('rotate', key)}>Rotate</button><button className="text-button danger" disabled={busy} onClick={() => void mutate('revoke', key)}>Revoke</button></div>}</td></tr>)}</tbody></table></div> : <Empty>{error ? 'Keys could not be loaded.' : 'No API keys yet. Create a TEST key to begin integration.'}</Empty>}</Card>
    </>}
    <Card><h2>Give your developer these three things</h2><ol><li>The API key, shared through a secure channel. Full keys are shown only when created.</li><li>API base URL: <code>{window.location.origin}/v1</code></li><li><a href="/docs/#quickstart">LocalPrice integration guide</a>, including quote creation and checkout verification.</li></ol><p className="security-note">Keep keys in backend environment variables. Never include them in browser code.</p></Card>
    {secret && <div className="secret-modal" role="dialog" aria-modal="true" aria-labelledby="key-title"><Card><Status value="Shown once" /><h2 id="key-title">Save your new API key</h2><p>Copy it now and share it securely with your developer. It cannot be recovered after closing this window.</p><code>{secret}</code><div className="row"><button className="button primary" onClick={() => void copy()}>{copied ? 'Copied' : 'Copy API key'}</button><button className="button ghost" onClick={() => setSecret('')}>I have saved it</button></div></Card></div>}
  </>;
}
