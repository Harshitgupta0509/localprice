import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { api, DashboardApiError } from '../api';
import { useAuth } from '../auth';
import { Notice } from '../components/Ui';

// Messages for ?google=<code> after the server redirects back from Google.
const googleMessages: Record<string, string> = {
  GOOGLE_NO_ACCOUNT: 'No LocalPrice account uses this Google email yet. Apply for access below to create one.',
  GOOGLE_LOGIN_CANCELLED: 'Google sign-in was cancelled.',
  GOOGLE_LOGIN_EXPIRED: 'That Google sign-in took too long. Please try again.',
  GOOGLE_EMAIL_UNVERIFIED: 'Your Google email address is not verified yet.',
  GOOGLE_ACCOUNT_MISMATCH: 'This email is already linked to a different Google account.',
  GOOGLE_LOGIN_DISABLED: 'Google sign-in is not available right now. Use your email and password.',
  WORKSPACE_NAME_REQUIRED: 'Enter your company or product name, then continue with Google.',
  EMAIL_ALREADY_REGISTERED: 'An account with this email already exists. Sign in instead.',
};

function GoogleMark() {
  return <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
    <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
    <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
    <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
    <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
  </svg>;
}

export function AuthPage({ mode }: { mode: 'login' | 'signup' }) {
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const [googleOn, setGoogleOn] = useState(false);
  const [params] = useSearchParams();
  const workspaceRef = useRef<HTMLInputElement>(null);
  const { refresh } = useAuth(); const navigate = useNavigate();
  const signup = mode === 'signup';
  const googleError = params.get('google');

  useEffect(() => {
    api<{ enabled: boolean }>('/auth/google').then((status) => setGoogleOn(status.enabled)).catch(() => setGoogleOn(false));
  }, []);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setBusy(true); setError('');
    const data = Object.fromEntries(new FormData(event.currentTarget));
    try {
      await api(`/auth/${mode}`, { method: 'POST', body: JSON.stringify(data) });
      await refresh(); navigate('/app');
    } catch (cause) { setError(cause instanceof DashboardApiError ? cause.message : 'Unable to continue. Please try again.'); }
    finally { setBusy(false); }
  };

  const continueWithGoogle = () => {
    const query = new URLSearchParams({ intent: mode });
    if (signup) {
      const workspace = workspaceRef.current?.value.trim() ?? '';
      if (workspace.length < 2) {
        setError(googleMessages.WORKSPACE_NAME_REQUIRED!); workspaceRef.current?.focus(); return;
      }
      query.set('workspace', workspace);
    }
    window.location.assign(`/v1/dashboard/auth/google/start?${query.toString()}`);
  };

  const shownError = error || (googleError ? googleMessages[googleError] ?? 'Google sign-in failed. Please try again.' : '');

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
        {shownError && <Notice tone="bad">{shownError}</Notice>}
        {signup && <label className="field">Company or product name<input ref={workspaceRef} name="organizationName" required minLength={2} autoComplete="organization" /></label>}
        {googleOn && <>
          <button type="button" className="button google-button wide" onClick={continueWithGoogle}>
            <GoogleMark />Continue with Google
          </button>
          <div className="auth-divider" role="separator"><span>or with email</span></div>
        </>}
        {signup && <label className="field">Your name<input name="name" required minLength={2} autoComplete="name" /></label>}
        <label className="field">Work email<input type="email" name="email" required autoComplete="email" /></label>
        <label className="field">Password<input type="password" name="password" required minLength={12} autoComplete={signup ? 'new-password' : 'current-password'} />{signup && <small>At least 12 characters.</small>}</label>
        <button className="button primary wide" disabled={busy}>{busy ? 'Please wait…' : signup ? 'Create workspace' : 'Sign in'}</button>
        <p className="auth-switch">{signup ? <>Already have an account? <Link className="text-link" to="/login">Sign in</Link></> : <>New to LocalPrice? <Link className="text-link" to="/signup">Apply for API access</Link></>}</p>
      </form>
    </section>
  </div>;
}
