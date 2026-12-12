import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, FlaskConical } from 'lucide-react';
import { api } from '../api';
import { useDashboard } from '../components/DashboardLayout';
import { CopyButton, EmptyState, Notice, PageHeader, Panel, errorMessage } from '../components/Ui';

const currencies = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'SGD', 'JPY', 'KRW', 'AED'] as const;
const productTypes = [['saas', 'SaaS'], ['ai_tool', 'AI tool'], ['developer_tool', 'Developer tool'], ['creator_tool', 'Creator tool'], ['online_course', 'Online course'], ['gaming', 'Gaming']] as const;
const symbols: Record<string, string> = { USD: '$', EUR: '€', GBP: '£', CAD: 'CA$', AUD: 'A$', SGD: 'S$', JPY: '¥', KRW: '₩', AED: 'AED ' };

type Preview = {
  pricingMode: 'localized' | 'fx'; sourceAmount: string; sourceCurrency: string; localizedAmount: string; productType: string | null;
  fx: { rate: string | null; provider: string | null; asOf: string | null; convertedAmount: string | null };
  adjustments: { affordabilityFactor: string | null; categoryFactor: string | null; rawRecommendedAmount: string | null };
  constraints: { effectiveFloor: string | null; effectiveCeiling: string | null; constraintsSatisfied: boolean };
  recommendation: { amount: string; range: { min: string | null; max: string | null } };
  rounding: { strategy: string };
};
type Request = { amount: number; currency: string; targetMarket: 'IN'; pricingMode: 'localized' | 'fx'; productType?: string };

const inr = (value: string | null) => value === null ? '—' : `₹${Number(value).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const source = (amount: string, currency: string) => `${symbols[currency] ?? ''}${Number(amount).toLocaleString('en-US', { maximumFractionDigits: 4 })}`;
const factor = (value: string | null) => value === null ? null : `× ${Number(value).toFixed(3)}`;

export function PlaygroundPage() {
  const { organization, projects } = useDashboard();
  const active = projects.filter((project) => project.status === 'ACTIVE');
  const [projectId, setProjectId] = useState('');
  const selected = active.find((project) => project.id === projectId)?.id ?? active[0]?.id ?? '';
  const [mode, setMode] = useState<'localized' | 'fx'>('localized');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ preview: Preview; request: Request }>();
  const approved = organization.accessStatus === 'APPROVED';

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const productType = String(form.get('productType') ?? '');
    const request: Request = { amount: Number(form.get('amount')), currency: String(form.get('currency')), targetMarket: 'IN', pricingMode: mode,
      ...(mode === 'localized' && productType ? { productType } : {}) };
    setBusy(true); setError('');
    try { setResult({ request, preview: await api<Preview>(`/organizations/${organization.id}/projects/${selected}/playground`, { method: 'POST', body: JSON.stringify(request) }) }); }
    catch (cause) { setError(errorMessage(cause, 'The price could not be calculated.')); }
    finally { setBusy(false); }
  };

  const curl = result ? `curl -X POST ${window.location.origin}/v1/prices/quote \\
  -H "Authorization: Bearer $LOCALPRICE_TEST_KEY" \\
  -H "Content-Type: application/json" \\
  -d '${JSON.stringify(result.request)}'` : '';

  if (!active.length) return <>
    <PageHeader title="Playground" description="Try a price with your project's rules before writing any code." />
    <Panel><EmptyState icon={FlaskConical} title="Create a project first" action={<Link className="button primary" to="/app/projects">Create project</Link>}>The playground uses a project's pricing rules, so it needs at least one active project.</EmptyState></Panel>
  </>;

  const preview = result?.preview;
  return <>
    <PageHeader title="Playground" description="See exactly what the API would return for a price, using this project's pricing rules. Nothing is saved and no quota is used." />
    {!approved && <Notice tone="warn" title="Available after approval">The playground runs the real pricing engine, so it unlocks with API access.</Notice>}
    <div className="playground">
      <Panel title="Your price" className="playground-form">
        <form className="form" onSubmit={(event) => void submit(event)}>
          <label className="field">Project
            <select value={selected} onChange={(event) => setProjectId(event.target.value)}>{active.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select>
          </label>
          <div className="field-row">
            <label className="field grow">Price in your currency<input name="amount" type="number" min="0.01" step="0.01" defaultValue="49" required inputMode="decimal" /></label>
            <label className="field">Currency<select name="currency" defaultValue="USD">{currencies.map((currency) => <option key={currency}>{currency}</option>)}</select></label>
          </div>
          <fieldset className="field">
            <legend>Pricing mode</legend>
            <div className="segmented">
              <label><input type="radio" name="mode" checked={mode === 'localized'} onChange={() => setMode('localized')} /><span><strong>Localized</strong><small>Adjusted for Indian buyers</small></span></label>
              <label><input type="radio" name="mode" checked={mode === 'fx'} onChange={() => setMode('fx')} /><span><strong>FX only</strong><small>Plain currency conversion</small></span></label>
            </div>
          </fieldset>
          {mode === 'localized' && <label className="field">Product type<select name="productType" defaultValue=""><option value="">Use project default</option>{productTypes.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>}
          <p className="hint">Target market: India (INR).</p>
          {error && <Notice tone="bad">{error}</Notice>}
          <button className="button primary wide" disabled={busy || !approved}>{busy ? 'Calculating…' : 'Calculate INR price'}</button>
        </form>
      </Panel>

      <Panel title="What the API returns" className="playground-result">
        {!preview ? <EmptyState icon={FlaskConical} title="Run a calculation">The recommended INR price and every step behind it will appear here.</EmptyState> : <>
          <div className="conversion">
            <span className="num from">{source(preview.sourceAmount, preview.sourceCurrency)} <small>{preview.sourceCurrency}</small></span>
            <ArrowRight size={22} aria-hidden="true" />
            <strong className="num to">{inr(preview.recommendation.amount)}</strong>
          </div>
          {preview.recommendation.range.min && preview.recommendation.range.max && <p className="hint">Recommended range {inr(preview.recommendation.range.min)} – {inr(preview.recommendation.range.max)}</p>}
          <ol className="trace" aria-label="How the price was calculated">
            <li><span>Market FX rate</span><b className="num">{preview.fx.rate ? `1 ${preview.sourceCurrency} = ₹${Number(preview.fx.rate).toFixed(4)}` : '—'}</b></li>
            <li><span>Straight conversion</span><b className="num">{inr(preview.fx.convertedAmount)}</b></li>
            {preview.pricingMode === 'localized' && <>
              <li><span>India affordability</span><b className="num">{factor(preview.adjustments.affordabilityFactor) ?? 'Not applied'}</b></li>
              <li><span>Product category{preview.productType ? ` · ${preview.productType.replaceAll('_', ' ')}` : ''}</span><b className="num">{factor(preview.adjustments.categoryFactor) ?? 'Not applied'}</b></li>
              <li><span>Before rounding</span><b className="num">{inr(preview.adjustments.rawRecommendedAmount)}</b></li>
              {(preview.constraints.effectiveFloor || preview.constraints.effectiveCeiling) && <li><span>Your floor / ceiling</span><b className="num">{inr(preview.constraints.effectiveFloor)} / {inr(preview.constraints.effectiveCeiling)}</b></li>}
            </>}
            <li className="final"><span>{preview.pricingMode === 'localized' ? 'Rounded to an Indian price point' : 'Rounded to paise'}</span><b className="num">{inr(preview.recommendation.amount)}</b></li>
          </ol>
          {!preview.constraints.constraintsSatisfied && <Notice tone="warn">Your floor is above your ceiling, so the floor was used. Review this project's pricing rules.</Notice>}
          <div className="snippet">
            <div className="snippet-head"><span>Same request from your backend</span><CopyButton value={curl} className="button small" /></div>
            <pre><code>{curl}</code></pre>
          </div>
          <p className="hint">A real API call also returns a <code>quoteId</code>. Verify it on your server just before checkout and charge the verified amount.</p>
        </>}
      </Panel>
    </div>
  </>;
}
