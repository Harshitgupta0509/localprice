import { useEffect, useState, type FormEvent } from 'react';
import { api, DashboardApiError } from '../api';
import { useDashboard } from '../components/DashboardLayout';
import { Card, ErrorNotice, PageHeader } from '../components/Ui';

const constraintFields = ['maximumRegionalDiscountPercent', 'minimumRevenueRetentionPercent', 'minimumLocalizedPriceINR', 'maximumLocalizedPriceINR'] as const;
export function PricingRulesPage() {
  const { organization, projects, canManage } = useDashboard(); const [projectId, setProjectId] = useState(projects[0]?.id ?? '');
  const [rules, setRules] = useState<Record<string, any>>({}); const [message, setMessage] = useState(''); const [error, setError] = useState('');
  useEffect(() => { if (!projectId && projects[0]) setProjectId(projects[0].id); }, [projects]);
  useEffect(() => { if (projectId) void api<Record<string, any>>(`/organizations/${organization.id}/projects/${projectId}/pricing-rules`).then(setRules); }, [projectId]);
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setError(''); setMessage(''); const form = new FormData(event.currentTarget);
    const sellerConstraints = Object.fromEntries(constraintFields.flatMap((field) => { const value = form.get(field); return value === '' || value === null ? [] : [[field, Number(value)]]; }));
    const payload = { defaultProductType: form.get('defaultProductType') || undefined, roundingStrategy: 'nearest_local_price_point', ...(Object.keys(sellerConstraints).length ? { sellerConstraints } : {}) };
    try { const saved = await api<Record<string, any>>(`/organizations/${organization.id}/projects/${projectId}/pricing-rules`, { method: 'PUT', body: JSON.stringify(payload) }); setRules(saved); setMessage('Pricing defaults saved.'); }
    catch (cause) { setError(cause instanceof DashboardApiError ? cause.message : 'Unable to save pricing rules.'); }
  };
  return <><PageHeader title="Pricing Rules" description="Project defaults apply when an API request omits that field." /><div className="toolbar"><select value={projectId} onChange={(event) => setProjectId(event.target.value)}>{projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select></div><Card className="form-card"><div className="precedence"><b>Precedence</b><span>Request constraint</span><i>overrides</i><span>Project default</span><i>overrides</i><span>LocalPrice default</span></div>{error && <ErrorNotice message={error} />}{message && <div className="notice success">{message}</div>}<form className="rule-form" onSubmit={save}><label>Default product type<select name="defaultProductType" defaultValue={rules.defaultProductType ?? ''} disabled={!canManage}><option value="">Require in request</option>{['saas','ai_tool','developer_tool','creator_tool','online_course','gaming'].map((value) => <option key={value}>{value}</option>)}</select></label>{constraintFields.map((field) => <label key={`${projectId}-${field}`}>{field.replace(/([A-Z])/g, ' $1')}<input name={field} type="number" min="0" step="0.01" defaultValue={rules.sellerConstraints?.[field] ?? ''} disabled={!canManage} /></label>)}{canManage && <button className="button primary">Save pricing rules</button>}</form></Card></>;
}
