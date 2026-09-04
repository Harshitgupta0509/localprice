import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, DashboardApiError } from '../api';
import { useAuth } from '../auth';
import { ErrorNotice } from '../components/Ui';

export function AuthPage({ mode }: { mode: 'login' | 'signup' }) {
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const { refresh } = useAuth(); const navigate = useNavigate();
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setBusy(true); setError('');
    const data = Object.fromEntries(new FormData(event.currentTarget));
    try {
      await api(`/auth/${mode}`, { method: 'POST', body: JSON.stringify(data) });
      await refresh(); navigate('/app');
    } catch (cause) { setError(cause instanceof DashboardApiError ? cause.message : 'Unable to continue.'); }
    finally { setBusy(false); }
  };
  return <div className="auth-shell"><div className="auth-copy"><div className="brand large"><span className="brand-mark">L</span><span>LocalPrice</span></div><h1>Regional pricing infrastructure for global products.</h1><p>Create trusted, auditable INR prices and carry the same verified amount through checkout.</p><div className="code-card"><span>$49 USD</span><b>→</b><span className="accent">₹1,499 INR</span></div></div><div className="auth-panel"><form className="auth-card" onSubmit={submit}><span className="eyebrow">Client workspace</span><h2>{mode === 'login' ? 'Client sign in' : 'Apply for API Access'}</h2><p>{mode === 'login' ? 'Sign in to your LocalPrice workspace.' : 'Create your workspace, submit an approval request, and follow its status from your dashboard.'}</p>{error && <ErrorNotice message={error} />}{mode === 'signup' && <><label>Your name<input name="name" required minLength={2} autoComplete="name" /></label><label>Organization name<input name="organizationName" required minLength={2} /></label></>}<label>Work email<input type="email" name="email" required autoComplete="email" /></label><label>Password<input type="password" name="password" required minLength={12} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} /></label><button className="button primary wide" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Sign in to workspace' : 'Create workspace'}</button><small>{mode === 'login' ? <>New to LocalPrice? <Link to="/signup">Apply for API Access</Link></> : <>Already have a client account? <Link to="/login">Sign in</Link></>}</small></form></div></div>;
}
