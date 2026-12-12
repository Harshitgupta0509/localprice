import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { SlidersHorizontal } from 'lucide-react';
import { api } from '../api';
import { useDashboard } from '../components/DashboardLayout';
import { EmptyState, Notice, PageHeader, Panel, Skeleton, errorMessage } from '../components/Ui';

type Rules = { defaultProductType?: string; sellerConstraints?: Record<string, number> };
const productTypes = [['saas', 'SaaS'], ['ai_tool', 'AI tool'], ['developer_tool', 'Developer tool'], ['creator_tool', 'Creator tool'], ['online_course', 'Online course'], ['gaming', 'Gaming']] as const;
const constraints = [
  ['maximumRegionalDiscountPercent', 'Largest discount', '%', 'The INR price never falls more than this below the straight FX conversion.'],
  ['minimumRevenueRetentionPercent', 'Keep at least', '%', 'Share of the FX-converted price you always keep.'],
  ['minimumLocalizedPriceINR', 'Lowest INR price', '₹', 'Absolute floor for any localized price.'],
  ['maximumLocalizedPriceINR', 'Highest INR price', '₹', 'Absolute ceiling for any localized price.'],
] as const;

export function PricingRulesPage() {
  const { organization, projects, canManage } = useDashboard();
  const [selection, setSelection] = useState('');
  const projectId = projects.find((project) => project.id === selection)?.id ?? projects[0]?.id ?? '';
  const [rules, setRules] = useState<Rules>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const path = `/organizations/${organization.id}/projects/${projectId}/pricing-rules`;
  const config = projects.find((project) => project.id === projectId)?.pricingConfig as { strategy?: unknown } | null | undefined;
  const strategyActive = Boolean(config?.strategy);

  useEffect(() => {
    if (!projectId) return;
    let active = true;
    setRules(undefined); setMessage(''); setError('');
    void api<Rules>(path).then((value) => { if (active) setRules(value ?? {}); })
      .catch((cause) => { if (active) { setRules({}); setError(errorMessage(cause, 'Unable to load pricing rules.')); } });
    return () => { active = false; };
  }, [path, projectId]);

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setError(''); setMessage(''); setBusy(true);
    const form = new FormData(event.currentTarget);
    const sellerConstraints = Object.fromEntries(constraints.flatMap(([field]) => { const value = form.get(field); return value === '' || value === null ? [] : [[field, Number(value)]]; }));
    const payload = { defaultProductType: form.get('defaultProductType') || undefined, roundingStrategy: 'nearest_local_price_point', ...(Object.keys(sellerConstraints).length ? { sellerConstraints } : {}) };
    try { setRules(await api<Rules>(path, { method: 'PUT', body: JSON.stringify(payload) })); setMessage('Pricing rules saved. New quotes for this project use them right away.'); }
    catch (cause) { setError(errorMessage(cause, 'Unable to save pricing rules.')); }
    finally { setBusy(false); }
  };

  if (!projects.length) return <>
    <PageHeader title="Limits for amount quotes" description="Guardrails for localized prices." />
    <Panel><EmptyState icon={SlidersHorizontal} title="Create a project first" action={<Link className="button primary" to="/app/projects">Create project</Link>}>Rules are set per project.</EmptyState></Panel>
  </>;

  return <>
    <PageHeader title="Limits for amount quotes" description="Older, amount-based guardrails for projects that quote any amount instead of fixed plans. Rules saved here are final: an API request cannot loosen them." />
    <div className="toolbar">
      <label className="field inline">Project<select value={projectId} onChange={(event) => setSelection(event.target.value)}>{projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select></label>
    </div>
    {strategyActive && <Notice tone="info" title="This project uses Plans & pricing" action={<Link className="button small" to="/app/pricing">Open Plans & pricing</Link>}>
      Its saved India discount and protection rules price every quote, including amount quotes. The limits below are not used while a plan strategy is saved.
    </Notice>}
    <div className="rules-layout">
      <Panel title="Defaults and limits">
        {!rules ? <Skeleton rows={5} /> : <form key={`${projectId}-${JSON.stringify(rules)}`} className="form" onSubmit={(event) => void save(event)}>
          <label className="field">Default product type
            <select name="defaultProductType" defaultValue={rules.defaultProductType ?? ''} disabled={!canManage}>
              <option value="">None: every request must send one</option>
              {productTypes.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
            <small>Used when a localized request does not say what kind of product it is.</small>
          </label>
          <div className="field-grid">
            {constraints.map(([field, label, unit, help]) => <label className="field" key={field}>{label}
              <span className={`affix ${unit === '₹' ? 'before' : 'after'}`} data-unit={unit}>
                <input name={field} type="number" min="0" max={unit === '%' ? 100 : undefined} step="0.01" placeholder="No limit" defaultValue={rules.sellerConstraints?.[field] ?? ''} disabled={!canManage} />
              </span>
              <small>{help}</small>
            </label>)}
          </div>
          {error && <Notice tone="bad">{error}</Notice>}
          {message && <Notice tone="ok">{message}</Notice>}
          {canManage ? <div><button className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Save rules'}</button></div> : <p className="hint">Only owners and admins can change pricing rules.</p>}
        </form>}
      </Panel>
      <Panel title="Which value wins">
        <ol className="precedence">
          <li><strong>Plans & pricing</strong><span>When saved, it prices every quote for this project</span></li>
          <li><strong>This page</strong><span>Limits for amount quotes; a request cannot override them</span></li>
          <li><strong>LocalPrice defaults</strong><span>Built-in India pricing model</span></li>
        </ol>
        <p className="hint">Check a rule's effect in the <Link className="text-link" to="/app/playground">Playground</Link> before changing it for live traffic. FX-only quotes ignore these limits.</p>
      </Panel>
    </div>
  </>;
}
