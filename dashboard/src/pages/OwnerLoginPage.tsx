import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { api, DashboardApiError } from '../api';
import { useAuth } from '../auth';
import { ErrorNotice } from '../components/Ui';

type OwnerLoginResponse = { isPlatformAdmin: boolean };

export function OwnerLoginPage() {
  const { user, isPlatformAdmin, refresh, logout } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (user && isPlatformAdmin) return <Navigate to="/owner" replace />;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    const data = Object.fromEntries(new FormData(event.currentTarget));
    try {
      const result = await api<OwnerLoginResponse>('/auth/owner-login', {
        method: 'POST',
        body: JSON.stringify(data),
      });
      if (!result.isPlatformAdmin) throw new Error('Owner authorization could not be verified.');
      await refresh();
      navigate('/owner', { replace: true });
    } catch (cause) {
      if (user) await logout().catch(() => undefined);
      setError(cause instanceof DashboardApiError || cause instanceof Error ? cause.message : 'Unable to sign in.');
    } finally {
      setBusy(false);
    }
  };

  return <div className="owner-auth-shell">
    <div className="owner-auth-glow" />
    <form className="owner-auth-card" onSubmit={submit}>
      <div className="owner-lock" aria-hidden="true">L</div>
      <span className="eyebrow">Private administration</span>
      <h1>Log in to owner console</h1>
      <p>Restricted access for the LocalPrice platform owner.</p>
      {user && !isPlatformAdmin && <ErrorNotice message="A client account is currently signed in. Log out before using the owner console." />}
      {error && <ErrorNotice message={error} />}
      <label>Email address<input type="email" name="email" required autoComplete="username" disabled={Boolean(user)} /></label>
      <label>Password<input type="password" name="password" required minLength={12} autoComplete="current-password" disabled={Boolean(user)} /></label>
      {user && !isPlatformAdmin
        ? <button type="button" className="button primary wide" onClick={() => void logout()} disabled={busy}>Log out client account</button>
        : <button className="button primary wide" disabled={busy}>{busy ? 'Verifying…' : 'Enter owner console'}</button>}
      <small>Protected by account credentials and an owner-email allowlist.</small>
    </form>
  </div>;
}
