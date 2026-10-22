import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { api, DashboardApiError } from '../api';
import { useAuth } from '../auth';
import { Notice } from '../components/Ui';

type OwnerLoginResponse = { isPlatformAdmin: boolean };

export function OwnerLoginPage() {
  const { user, isPlatformAdmin, refresh, logout } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (user && isPlatformAdmin) return <Navigate to="/owner" replace />;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true); setError('');
    const data = Object.fromEntries(new FormData(event.currentTarget));
    try {
      const result = await api<OwnerLoginResponse>('/auth/owner-login', { method: 'POST', body: JSON.stringify(data) });
      if (!result.isPlatformAdmin) throw new Error('Owner authorization could not be verified.');
      await refresh();
      navigate('/owner', { replace: true });
    } catch (cause) {
      if (user) await logout().catch(() => undefined);
      setError(cause instanceof DashboardApiError || cause instanceof Error ? cause.message : 'Unable to sign in.');
    } finally { setBusy(false); }
  };

  return <div className="owner-login">
    <form className="auth-form dark-card" onSubmit={(event) => void submit(event)}>
      <span className="brand light"><span className="brand-mark">L</span>LocalPrice<span className="owner-tag">Owner</span></span>
      <h2>Owner console</h2>
      <p>Approve customers, set limits and read feedback. Only allowlisted owner accounts can sign in.</p>
      {user && !isPlatformAdmin && <Notice tone="warn">A customer account is signed in on this browser. Sign it out to continue.</Notice>}
      {error && <Notice tone="bad">{error}</Notice>}
      <label className="field">Email<input type="email" name="email" required autoComplete="username" disabled={Boolean(user)} /></label>
      <label className="field">Password<input type="password" name="password" required minLength={12} autoComplete="current-password" disabled={Boolean(user)} /></label>
      {user && !isPlatformAdmin
        ? <button type="button" className="button primary wide" onClick={() => void logout()} disabled={busy}>Sign out customer account</button>
        : <button className="button primary wide" disabled={busy}>{busy ? 'Verifying…' : 'Sign in'}</button>}
      <small className="owner-login-foot"><ShieldCheck size={14} aria-hidden="true" />Credentials plus an owner email allowlist</small>
    </form>
  </div>;
}
