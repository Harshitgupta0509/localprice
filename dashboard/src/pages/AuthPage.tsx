import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { api, DashboardApiError } from '../api';
import { useAuth } from '../auth';
import { Notice } from '../components/Ui';

export function AuthPage({ mode }: { mode: 'login' | 'signup' }) {
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const { refresh } = useAuth(); const navigate = useNavigate();
  const signup = mode === 'signup';
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setBusy(true); setError('');
    const data = Object.fromEntries(new FormData(event.currentTarget));
    try {
      await api(`/auth/${mode}`, { method: 'POST', body: JSON.stringify(data) });
      await refresh(); navigate('/app');
    } catch (cause) { setError(cause instanceof DashboardApiError ? cause.message : 'Unable to continue. Please try again.'); }
    finally { setBusy(false); }
  };
  return <div className="auth">
    <section className="auth-story">
      <a className="brand light" href="/"><span className="brand-mark">₹</span>LocalPrice</a>
      <div>
        <h1>Fair INR prices your checkout can trust.</h1>
        <p>Turn a global price into an India-ready one, then verify the exact amount on your server before you charge.</p>
        <div className="auth-demo" aria-label="Example: 49 US dollars becomes 1,499 rupees">
          <span className="num">$49 USD</span><ArrowRight size={18} aria-hidden="true" /><strong className="num">₹1,499</strong>
        </div>
      </div>
      <ol className="auth-steps">
        <li>{signup ? 'Create your workspace' : 'Sign in'}</li>
        <li>Get approved for Early Access</li>
        <li>Create a key and integrate</li>
      </ol>
    </section>
    <section className="auth-panel">
      <form className="auth-form" onSubmit={(event) => void submit(event)}>
        <h2>{signup ? 'Apply for API access' : 'Sign in to your workspace'}</h2>
        <p>{signup ? 'Free during Early Access. Create a workspace, request approval, and follow its status from your dashboard.' : 'Welcome back.'}</p>
        {error && <Notice tone="bad">{error}</Notice>}
        {signup && <>
          <label className="field">Your name<input name="name" required minLength={2} autoComplete="name" /></label>
          <label className="field">Company or product name<input name="organizationName" required minLength={2} autoComplete="organization" /></label>
        </>}
        <label className="field">Work email<input type="email" name="email" required autoComplete="email" /></label>
        <label className="field">Password<input type="password" name="password" required minLength={12} autoComplete={signup ? 'new-password' : 'current-password'} />{signup && <small>At least 12 characters.</small>}</label>
        <button className="button primary wide" disabled={busy}>{busy ? 'Please wait…' : signup ? 'Create workspace' : 'Sign in'}</button>
        <p className="auth-switch">{signup ? <>Already have an account? <Link className="text-link" to="/login">Sign in</Link></> : <>New to LocalPrice? <Link className="text-link" to="/signup">Apply for API access</Link></>}</p>
      </form>
    </section>
  </div>;
}
