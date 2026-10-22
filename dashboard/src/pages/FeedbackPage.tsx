import { useState, type FormEvent } from 'react';
import { api } from '../api';
import { useDashboard } from '../components/DashboardLayout';
import { Notice, PageHeader, Panel, errorMessage } from '../components/Ui';

const ratings = [['VERY_USEFUL', 'Very useful'], ['USEFUL', 'Useful'], ['NOT_SURE', 'Not sure yet'], ['NOT_USEFUL', 'Not useful']] as const;

export function FeedbackPage() {
  const { organization, projects } = useDashboard();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget, data = new FormData(form);
    setBusy(true); setError(''); setSaved(false);
    try {
      await api(`/organizations/${organization.id}/feedback`, { method: 'POST', body: JSON.stringify({
        rating: data.get('rating'), comment: String(data.get('comment') ?? '').trim() || undefined,
        projectId: data.get('projectId') || undefined, quoteId: String(data.get('quoteId') ?? '').trim() || undefined,
      }) });
      setSaved(true); form.reset();
    } catch (cause) { setError(errorMessage(cause, 'Feedback could not be sent. Please try again.')); }
    finally { setBusy(false); }
  };
  return <>
    <PageHeader title="Feedback" description="LocalPrice is in Early Access. Tell us what works, what is missing, or that you need a higher limit; every message is read by the team." />
    <Panel className="narrow">
      <form className="form" onSubmit={(event) => void submit(event)}>
        <fieldset className="field">
          <legend>How useful is LocalPrice so far?</legend>
          <div className="choice-row">{ratings.map(([value, label], index) => <label key={value} className="choice"><input type="radio" name="rating" value={value} defaultChecked={index === 1} required /><span>{label}</span></label>)}</div>
        </fieldset>
        <label className="field">What should we know?<textarea name="comment" rows={6} maxLength={2000} placeholder="What worked, what got in the way, which markets or limits you need…" /></label>
        <div className="field-row">
          <label className="field grow">About a project <span className="optional">optional</span><select name="projectId" defaultValue=""><option value="">General feedback</option>{projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}</select></label>
          <label className="field grow">About a quote <span className="optional">optional</span><input name="quoteId" placeholder="quote_…" maxLength={64} pattern="quote_[A-Za-z0-9_-]{24,32}" /></label>
        </div>
        <p className="hint">Please leave out API keys, passwords, payment details and your customers' personal data.</p>
        {error && <Notice tone="bad">{error}</Notice>}
        {saved && <Notice tone="ok" title="Thank you">Your feedback reached the LocalPrice team.</Notice>}
        <div><button className="button primary" disabled={busy}>{busy ? 'Sending…' : 'Send feedback'}</button></div>
      </form>
    </Panel>
  </>;
}
