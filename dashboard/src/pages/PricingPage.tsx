import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, ChevronUp, History, Plus, ShieldCheck, Tags, Trash2 } from 'lucide-react';
import { api } from '../api';
import { useDashboard } from '../components/DashboardLayout';
import { Badge, EmptyState, Notice, PageHeader, Panel, Skeleton, formatDateTime, useConfirm } from '../components/Ui';
import {
  adjustmentLabel, blankStrategy, currencies, describeError, floorLabel, intervalLabel, money, productTypes, rupees, slug, templates,
  type Drift, type Interval, type PlanInput, type Preview, type StrategyInput, type StrategyState,
} from '../pricing';

const sameStrategy = (left: StrategyInput | undefined, right: StrategyInput | undefined) => JSON.stringify(left) === JSON.stringify(right);

const stripStored = (stored: StrategyState['strategy']): StrategyInput | undefined => {
  if (!stored) return undefined;
  const { version: _v, savedAt: _s, savedBy: _b, hash: _h, ...input } = stored;
  return input;
};

const planProblems = (strategy: StrategyInput) => strategy.plans.flatMap((plan) => [
  !plan.name.trim() ? 'Every plan needs a name.' : null,
  !(plan.amount > 0) ? `${plan.name || 'A plan'} needs a price above zero.` : null,
].filter(Boolean) as string[]);

const optionalNumber = (value: string) => value === '' ? undefined : Number(value);

export function PricingPage() {
  const { organization, projects, canManage, refreshProjects } = useDashboard();
  const active = projects.filter((project) => project.status === 'ACTIVE');
  const [selection, setSelection] = useState('');
  const projectId = active.find((project) => project.id === selection)?.id ?? active[0]?.id ?? '';
  const base = `/organizations/${organization.id}/projects/${projectId}`;

  const [state, setState] = useState<StrategyState>();
  const [drift, setDrift] = useState<Drift>();
  const [draft, setDraft] = useState<StrategyInput>();
  const [preview, setPreview] = useState<Preview>();
  const [previewError, setPreviewError] = useState('');
  const [previewing, setPreviewing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const confirm = useConfirm();
  const previewRun = useRef(0);

  const load = async () => {
    const next = await api<StrategyState>(`${base}/strategy`);
    setState(next);
    setDraft(stripStored(next.strategy));
    void api<Drift>(`${base}/price-list/drift`).then(setDrift).catch(() => setDrift(undefined));
  };

  useEffect(() => {
    if (!projectId) return;
    setState(undefined); setDraft(undefined); setPreview(undefined); setDrift(undefined); setError(''); setMessage(''); setPreviewError('');
    void load().catch((cause) => setError(describeError(cause, [], 'Unable to load pricing for this project.')));
  }, [base, projectId]);

  const saved = stripStored(state?.strategy ?? null);
  const dirty = Boolean(draft) && !sameStrategy(draft, saved);
  const problems = draft ? planProblems(draft) : [];

  // Live India prices for the draft, a moment after the last edit.
  useEffect(() => {
    if (!draft || draft.plans.length === 0 || problems.length) { setPreview(undefined); setPreviewError(''); return; }
    const run = ++previewRun.current;
    setPreviewing(true);
    const timer = window.setTimeout(() => {
      void api<Preview>(`${base}/strategy/preview`, { method: 'POST', body: JSON.stringify(draft) })
        .then((result) => { if (run === previewRun.current) { setPreview(result); setPreviewError(''); } })
        .catch((cause) => { if (run === previewRun.current) { setPreview(undefined); setPreviewError(describeError(cause, draft.plans, 'These rules could not be priced.')); } })
        .finally(() => { if (run === previewRun.current) setPreviewing(false); });
    }, 450);
    return () => window.clearTimeout(timer);
  }, [JSON.stringify(draft), base]);

  const update = (change: Partial<StrategyInput>) => setDraft((current) => current ? { ...current, ...change } : current);
  const updatePlan = (index: number, change: Partial<PlanInput>) => setDraft((current) => current ? {
    ...current, plans: current.plans.map((plan, position) => position === index ? { ...plan, ...change } : plan),
  } : current);
  const addPlan = () => setDraft((current) => {
    if (!current) return current;
    const name = `Plan ${current.plans.length + 1}`;
    return { ...current, plans: [...current.plans, { id: slug(name, current.plans.map((plan) => plan.id)), name, amount: 19, currency: current.plans[0]?.currency ?? 'USD', interval: 'month' }] };
  });
  const removePlan = (index: number) => setDraft((current) => current ? {
    ...current,
    plans: current.plans.filter((_, position) => position !== index)
      .map((plan) => plan.annualOf === current.plans[index]?.id ? { ...plan, annualOf: undefined } : plan),
  } : current);

  const save = async () => {
    if (!draft || !state) return;
    setBusy(true); setError(''); setMessage('');
    try {
      await api(`${base}/strategy`, { method: 'PUT', body: JSON.stringify({ strategy: draft, baseVersion: state.strategy?.version ?? 0 }) });
      await load(); void refreshProjects();
      setMessage('Saved. Publish when you want checkout to use these prices.');
    } catch (cause) { setError(describeError(cause, draft.plans, 'Unable to save this strategy.')); }
    finally { setBusy(false); }
  };

  const publish = () => {
    if (!state?.strategy) return;
    const version = state.strategy.version;
    const changes = (preview?.diff ?? []).filter((row) => row.change !== '0.00');
    confirm.ask({
      title: `Publish version ${version} prices?`,
      body: <>
        <p>Checkout will use these India prices, at today's exchange rates, until you publish again. Quotes already created keep their price.</p>
        {state.priceList && changes.length > 0 && <ul className="plain-list">{changes.map((row) => {
          const plan = preview?.plans.find((entry) => entry.planId === row.planId);
          return <li key={row.planId}><strong>{plan?.name ?? row.planId}</strong>: {row.published ? `${rupees(row.published)} → ` : 'new · '}{rupees(row.next)}</li>;
        })}</ul>}
        {state.priceList && changes.length === 0 && <p className="hint">No price changes; this refreshes the locked exchange rates.</p>}
      </>,
      confirmLabel: 'Publish prices',
      run: async () => {
        try {
          await api(`${base}/price-list/publish`, { method: 'POST', body: JSON.stringify({ strategyVersion: version }) });
          await load(); void refreshProjects();
          setMessage(`Version ${version} is live. Checkout now uses these prices.`);
        } catch (cause) { setError(describeError(cause, [], 'Unable to publish prices.')); }
      },
    });
  };

  const restore = (version: number) => confirm.ask({
    title: `Restore version ${version}?`,
    body: <p>This saves version {version}'s rules as a new version. Nothing changes at checkout until you publish.</p>,
    confirmLabel: 'Restore',
    run: async () => {
      try {
        await api(`${base}/strategy/rollback`, { method: 'POST', body: JSON.stringify({ version, baseVersion: state?.strategy?.version ?? 0 }) });
        await load();
        setMessage(`Version ${version} restored as a new version. Review it, then publish.`);
      } catch (cause) { setError(describeError(cause, [], 'Unable to restore that version.')); }
    },
  });

  const startFrom = (templateId: string | null) => {
    if (!state) return;
    const template = templates.find((entry) => entry.id === templateId);
    setDraft(template
      ? { ...template.strategy, discountPercent: state.presets[template.strategy.productType] ?? 55 }
      : blankStrategy(state.presets));
  };

  const priceByPlan = useMemo(() => new Map((preview?.plans ?? []).map((plan) => [plan.planId, plan])), [preview]);
  const publishedVersion = state?.priceList?.strategyVersion;
  const canPublish = canManage && !dirty && Boolean(state?.strategy) && (state?.strategy?.plans.length ?? 0) > 0
    && (publishedVersion !== state?.strategy?.version || Boolean(drift?.published && drift.repricingRecommended));

  if (!active.length) return <>
    <PageHeader title="Plans & pricing" description="Your India prices, worked out from the prices you already charge." />
    <Panel><EmptyState icon={Tags} title="Create a project first" action={<Link className="button primary" to="/app/projects">Create project</Link>}>Each product gets its own project, plans and India prices.</EmptyState></Panel>
  </>;

  return <>
    <PageHeader title="Plans & pricing"
      description="Tell us your plans and how much cheaper India should be. We work out every India price, keep your plans in order, and checkout charges exactly what you publish." />
    <div className="toolbar">
      {active.length > 1 && <label className="field inline">Project<select value={projectId} onChange={(event) => setSelection(event.target.value)}>{active.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select></label>}
      {state && <div className="badge-row">
        {state.strategy ? <Badge tone="neutral">Version {state.strategy.version} saved</Badge> : <Badge tone="warn">Not set up</Badge>}
        {publishedVersion ? <Badge tone="ok">Live: version {publishedVersion} · {formatDateTime(state.priceList!.publishedAt)}</Badge> : state.strategy && <Badge tone="warn">Not published</Badge>}
        {dirty && <Badge tone="accent">Unsaved changes</Badge>}
      </div>}
    </div>

    {drift?.published && drift.repricingRecommended && !drift.strategyChangedSincePublish && <Notice tone="warn" title={`Exchange rates moved ${drift.largestChangePercent}% since you published`}>
      Your threshold is {drift.thresholdPercent}%. {drift.diff.filter((row) => row.change && row.change !== '0.00').length} India prices would change if you publish again. Nothing changes until you do.
    </Notice>}
    {error && <Notice tone="bad">{error}</Notice>}
    {message && <Notice tone="ok">{message}</Notice>}

    {!state ? <Panel><Skeleton rows={6} /></Panel> : !draft ? <Panel title="Set up your India prices" description="Pick the closest starting point. You'll edit the plans and prices next; nothing goes live until you publish.">
      <div className="template-grid">
        {templates.map((template) => <button key={template.id} type="button" className="template" onClick={() => startFrom(template.id)} disabled={!canManage}>
          <strong>{template.label}</strong><span>{template.detail}</span>
        </button>)}
        <button type="button" className="template blank" onClick={() => startFrom(null)} disabled={!canManage}><strong>Start blank</strong><span>Add your own plans</span></button>
      </div>
      {!canManage && <p className="hint">Only owners and admins can set up pricing.</p>}
    </Panel> : <div className="pricing-layout">
      <div className="pricing-editor">
        <Panel title="How India is priced">
          <div className="form">
            <label className="field">What you sell
              <select value={draft.productType} disabled={!canManage} onChange={(event) => {
                const productType = event.target.value;
                update({ productType, discountPercent: state.presets[productType] ?? draft.discountPercent });
              }}>{productTypes.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
              <small>Sets a suggested discount. You can change it below.</small>
            </label>
            <div className="field">
              <span className="discount-head">India discount <strong className="num">{draft.discountPercent}%</strong></span>
              <input type="range" min={0} max={90} step={1} value={draft.discountPercent} disabled={!canManage}
                aria-label="India discount in percent" onChange={(event) => update({ discountPercent: Number(event.target.value) })} />
              <div className="chip-row">
                {[['Match conversion', 0], ['Gentle', 20], ['India-friendly', 40], [`Suggested for ${productTypes.find(([value]) => value === draft.productType)?.[1] ?? 'you'}`, state.presets[draft.productType] ?? 55]].map(([label, value]) =>
                  <button key={String(label)} type="button" className={`chip ${draft.discountPercent === value ? 'on' : ''}`} disabled={!canManage} onClick={() => update({ discountPercent: Number(value) })}>{label} · {value}%</button>)}
              </div>
              <small>How much cheaper than a straight currency conversion. Prices then round to familiar points like ₹999, so the final discount can differ by a few percent.</small>
            </div>
            <fieldset className="field">
              <legend>Show prices to buyers</legend>
              <div className="segmented">
                <label><input type="radio" checked={draft.taxDisplay === 'inclusive'} disabled={!canManage} onChange={() => update({ taxDisplay: 'inclusive' })} /><span><strong>Including GST</strong><small>₹999 is what the buyer pays (18% GST inside)</small></span></label>
                <label><input type="radio" checked={draft.taxDisplay === 'exclusive'} disabled={!canManage} onChange={() => update({ taxDisplay: 'exclusive' })} /><span><strong>Before GST</strong><small>GST is added at checkout</small></span></label>
              </div>
            </fieldset>
          </div>
        </Panel>

        <Panel title="Your plans" description="Prices you charge today, in your own currency." actions={canManage && <button type="button" className="button small" onClick={addPlan} disabled={draft.plans.length >= 50}><Plus size={14} aria-hidden="true" />Add plan</button>}>
          {draft.plans.length === 0 ? <EmptyState icon={Tags} title="No plans yet" action={canManage && <button type="button" className="button primary" onClick={addPlan}>Add your first plan</button>}>Add each plan you sell: monthly, yearly or one-time.</EmptyState>
            : <ul className="plan-list">{draft.plans.map((plan, index) => {
              const monthlies = draft.plans.filter((candidate) => candidate.interval === 'month' && candidate.id !== plan.id);
              const expanded = open[`${index}`];
              return <li key={index} className="plan-row">
                <div className="plan-main">
                  <label className="field grow">Plan name<input value={plan.name} disabled={!canManage} maxLength={80} onChange={(event) => updatePlan(index, { name: event.target.value })} /></label>
                  <label className="field plan-price">Price
                    <span className="price-pair">
                      <input type="number" min="0.01" step="0.01" inputMode="decimal" value={Number.isNaN(plan.amount) ? '' : plan.amount} disabled={!canManage} onChange={(event) => updatePlan(index, { amount: event.target.value === '' ? Number.NaN : Number(event.target.value) })} />
                      <select aria-label="Currency" value={plan.currency} disabled={!canManage} onChange={(event) => updatePlan(index, { currency: event.target.value })}>{currencies.map((currency) => <option key={currency}>{currency}</option>)}</select>
                    </span>
                  </label>
                  <label className="field">Billing
                    <select value={plan.interval} disabled={!canManage} onChange={(event) => updatePlan(index, { interval: event.target.value as Interval, ...(event.target.value !== 'year' ? { annualOf: undefined } : {}) })}>
                      <option value="month">Monthly</option><option value="year">Yearly</option><option value="one_time">One-time</option>
                    </select>
                  </label>
                  <div className="plan-tools">
                    <button type="button" className="icon-button" aria-expanded={Boolean(expanded)} aria-label={`More options for ${plan.name}`} onClick={() => setOpen((current) => ({ ...current, [`${index}`]: !expanded }))}>{expanded ? <ChevronUp size={17} /> : <ChevronDown size={17} />}</button>
                    {canManage && <button type="button" className="icon-button" aria-label={`Remove ${plan.name}`} onClick={() => removePlan(index)}><Trash2 size={16} /></button>}
                  </div>
                </div>
                {plan.interval === 'year' && <label className="field inline plan-link">Yearly version of
                  <select value={plan.annualOf ?? ''} disabled={!canManage} onChange={(event) => updatePlan(index, { annualOf: event.target.value || undefined })}>
                    <option value="">No monthly plan</option>
                    {monthlies.map((monthly) => <option key={monthly.id} value={monthly.id}>{monthly.name}</option>)}
                  </select>
                  <small>Keeps your yearly saving in India too.</small>
                </label>}
                {expanded && <div className="plan-more field-grid">
                  <label className="field">Discount for this plan<span className="affix after" data-unit="%"><input type="number" min="0" max="90" step="1" placeholder={`${draft.discountPercent} (same as above)`} value={plan.discountPercent ?? ''} disabled={!canManage} onChange={(event) => updatePlan(index, { discountPercent: optionalNumber(event.target.value) })} /></span><small>Useful for B2B plans that need a smaller discount.</small></label>
                  <label className="field">Lowest India price<span className="affix before" data-unit="₹"><input type="number" min="1" step="1" placeholder="No minimum" value={plan.minimumPriceINR ?? ''} disabled={!canManage} onChange={(event) => updatePlan(index, { minimumPriceINR: optionalNumber(event.target.value) })} /></span><small>As shown to buyers.</small></label>
                  <label className="field">Your cost per customer
                    <span className="price-pair">
                      <input type="number" min="0.01" step="0.01" placeholder="e.g. AI usage" value={plan.cost?.amount ?? ''} disabled={!canManage}
                        onChange={(event) => updatePlan(index, { cost: event.target.value === '' ? undefined : { amount: Number(event.target.value), currency: plan.cost?.currency ?? plan.currency } })} />
                      <select aria-label="Cost currency" value={plan.cost?.currency ?? plan.currency} disabled={!canManage || !plan.cost} onChange={(event) => plan.cost && updatePlan(index, { cost: { ...plan.cost, currency: event.target.value } })}>
                        {[...currencies, 'INR'].map((currency) => <option key={currency}>{currency}</option>)}
                      </select>
                    </span>
                    <small>{plan.interval === 'year' ? 'Per year.' : plan.interval === 'month' ? 'Per month.' : 'Per sale.'} The price never drops below this plus your minimum margin.</small>
                  </label>
                  <label className="field">ID for your code<input value={plan.id} disabled={!canManage} maxLength={48} onChange={(event) => updatePlan(index, { id: event.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, '') })} /><small>Your backend quotes this plan with <code>planId: "{plan.id}"</code>.</small></label>
                </div>}
              </li>;
            })}</ul>}
        </Panel>

        <Panel title="Protection" description="Hard limits. If your rules can't all be met, we refuse to save instead of giving a wrong price.">
          <div className="field-grid">
            <label className="field">Biggest discount allowed<span className="affix after" data-unit="%"><input type="number" min={draft.discountPercent} max="90" step="1" placeholder={`${Math.min(draft.discountPercent + 10, 90)} (automatic)`} value={draft.maximumDiscountPercent ?? ''} disabled={!canManage} onChange={(event) => update({ maximumDiscountPercent: optionalNumber(event.target.value) })} /></span><small>Rounding never goes past this.</small></label>
            <label className="field">Minimum margin over cost<span className="affix after" data-unit="%"><input type="number" min="0" max="95" step="1" placeholder="0" value={draft.minimumMarginPercent ?? ''} disabled={!canManage} onChange={(event) => update({ minimumMarginPercent: optionalNumber(event.target.value) })} /></span><small>Applies to plans where you entered a cost.</small></label>
            <label className="field">Re-price when rates move by<span className="affix after" data-unit="%"><input type="number" min="1" max="50" step="0.5" value={draft.repricingThresholdPercent} disabled={!canManage} onChange={(event) => update({ repricingThresholdPercent: Number(event.target.value) || 5 })} /></span><small>We tell you; publishing again is your call.</small></label>
          </div>
        </Panel>
      </div>

      <div className="pricing-side">
        <Panel title="Your India prices" description={draft.taxDisplay === 'inclusive' ? 'What Indian buyers pay, GST included. Today\'s rates.' : 'Before GST. Today\'s rates.'} className="india-prices">
          {problems.length > 0 ? <Notice tone="warn">{problems[0]}</Notice>
            : previewError ? <Notice tone="bad" title="These rules can't all be met">{previewError}</Notice>
            : !preview ? (draft.plans.length ? <Skeleton rows={draft.plans.length + 1} /> : <p className="hint">Add a plan to see its India price.</p>)
            : <ul className={`india-list ${previewing ? 'stale' : ''}`} aria-live="polite">{draft.plans.map((plan) => {
              const price = priceByPlan.get(plan.id);
              const diff = preview.diff.find((row) => row.planId === plan.id);
              if (!price) return null;
              return <li key={plan.id}>
                <div className="india-name"><strong>{plan.name}</strong><span>{money(price.source.amount, price.source.currency)} {intervalLabel[plan.interval]}</span></div>
                <div className="india-price">
                  <strong className="num">{rupees(price.price.amount)}</strong>
                  {diff?.published && diff.change !== '0.00' && <small className="was">live: {rupees(diff.published)}</small>}
                </div>
                <div className="india-meta">
                  <span>{Number(price.discount.actual).toFixed(0)}% below conversion</span>
                  {draft.taxDisplay === 'inclusive' && <span>incl. {rupees(price.price.gst)} GST</span>}
                  {price.annualSaving && <span>saves {price.annualSaving.indiaPercent}% vs monthly</span>}
                  {price.floorConstraint && price.floorConstraint !== 'maximum_discount' && Number(price.price.amount) <= Number(price.floor) + 100 && <span>held up by {floorLabel[price.floorConstraint]}</span>}
                  {price.adjustments.map((adjustment) => <span key={adjustment} className="adjusted">{adjustmentLabel[adjustment] ?? adjustment}</span>)}
                </div>
              </li>;
            })}</ul>}
          {preview && Object.keys(preview.rates).length > 0 && <p className="hint rates">{Object.entries(preview.rates).map(([currency, rate]) => `1 ${currency} = ₹${Number(rate.rate).toFixed(2)}`).join(' · ')}</p>}
          {canManage && <div className="pricing-actions">
            <button type="button" className="button primary wide" disabled={!dirty || busy || problems.length > 0 || Boolean(previewError)} onClick={() => void save()}>
              {busy ? 'Saving…' : dirty ? `Save as version ${(state.strategy?.version ?? 0) + 1}` : 'Saved'}
            </button>
            <button type="button" className="button wide" disabled={!canPublish || busy} onClick={publish}>
              {!dirty && publishedVersion !== undefined && publishedVersion === state.strategy?.version && !(drift?.published && drift.repricingRecommended) ? 'Prices are live' : 'Publish prices'}
            </button>
            {dirty && state.strategy && <button type="button" className="text-link" onClick={() => setDraft(saved)}>Discard changes</button>}
          </div>}
        </Panel>

        <Panel title="What we promise" className="promise">
          <ul className="promise-list">
            <li><ShieldCheck size={16} aria-hidden="true" />Never above a straight currency conversion</li>
            <li><ShieldCheck size={16} aria-hidden="true" />Never below your floors: biggest discount, minimum price, cost + margin</li>
            <li><ShieldCheck size={16} aria-hidden="true" />A pricier plan is never cheaper in India</li>
            <li><ShieldCheck size={16} aria-hidden="true" />Yearly never costs more than 12 months</li>
            <li><ShieldCheck size={16} aria-hidden="true" />Checkout charges exactly the published price</li>
          </ul>
          <p className="hint">GST at 18% is shown for convenience. Confirm your tax obligations with your accountant.</p>
        </Panel>

        {state.history.length > 0 && <Panel title="Earlier versions" flush>
          <ul className="activity">{state.history.slice(0, 6).map((entry) => <li key={entry.version}>
            <History size={15} aria-hidden="true" />
            <span><strong>Version {entry.version}</strong><small>{entry.discountPercent}% discount · {entry.planCount} plans · {formatDateTime(entry.savedAt)}</small></span>
            {canManage && <button type="button" className="text-link" onClick={() => restore(entry.version)}>Restore</button>}
          </li>)}</ul>
        </Panel>}
      </div>
    </div>}
    {confirm.element}
  </>;
}
