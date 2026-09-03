import { useState, type FormEvent } from 'react';
import { api } from '../api';
import { useDashboard } from '../components/DashboardLayout';
import { Card, ErrorNotice, PageHeader } from '../components/Ui';

export function FeedbackPage() {
  const { organization, projects } = useDashboard();
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [saved, setSaved] = useState(false);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const form = event.currentTarget, data = new FormData(form);
    setBusy(true); setError(''); setSaved(false);
    try {
      await api(`/organizations/${organization.id}/feedback`, { method: 'POST', body: JSON.stringify({
        rating: data.get('rating'), comment: data.get('comment') || undefined,
        projectId: data.get('projectId') || undefined, quoteId: data.get('quoteId') || undefined,
      }) });
      setSaved(true); form.reset();
    } catch { setError('Feedback could not be saved. Please try again.'); }
    finally { setBusy(false); }
  };
  return <><PageHeader title="Give feedback" description="Help us understand whether LocalPrice is useful in your integration." />
    <Card><form className="rule-form" onSubmit={event => void submit(event)}>
      <label>How useful is LocalPrice?<select name="rating" required><option value="VERY_USEFUL">Very useful</option><option value="USEFUL">Useful</option><option value="NOT_SURE">Not sure</option><option value="NOT_USEFUL">Not useful</option></select></label>
      <label>Project (optional)<select name="projectId"><option value="">General feedback</option>{projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <label>Quote ID (optional)<input name="quoteId" placeholder="quote_…" maxLength={64} /></label>
      <label>What worked, or what should change?<textarea name="comment" rows={5} maxLength={2000} /></label>
      <p className="muted">Please do not include API keys, passwords, payment details, or customer personal data.</p>
      {error && <ErrorNotice message={error} />}{saved && <p role="status">Thank you. Your feedback has been saved.</p>}
      <button className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Send feedback'}</button>
    </form></Card></>;
}
