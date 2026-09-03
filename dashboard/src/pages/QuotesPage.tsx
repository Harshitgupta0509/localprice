import { useEffect, useState } from 'react';
import { api } from '../api';
import { useDashboard } from '../components/DashboardLayout';
import { Card, Empty, PageHeader, Status } from '../components/Ui';

type PricingMode = 'localized' | 'fx';
type NullableValue = string | null;

type Quote = {
  quoteId: string;
  projectId: string;
  sourceAmount: string;
  sourceCurrency: string;
  localizedAmount: string;
  localizedCurrency: string;
  productType: string | null;
  pricingMode: 'LOCALIZED' | 'FX';
  pricingModelVersion: string;
  status: string;
  apiMode: string;
  createdAt: string;
  expiresAt: string;
};

type Detail = {
  quoteId: string;
  pricingMode: PricingMode;
  source: { amount: string; currency: string };
  recommendation: { amount: string; currency: string; range: { min: NullableValue; max: NullableValue } };
  fx: { rate: NullableValue; equivalentAmount: NullableValue; provider: NullableValue };
  adjustments: { affordabilityFactor: NullableValue; categoryFactor: NullableValue };
  constraints: { effectiveFloor: NullableValue; effectiveCeiling: NullableValue };
  productType: string | null;
  pricingModelVersion: string;
};

const displayValue = (value: NullableValue, prefix = '') => value === null ? 'Not applied' : `${prefix}${value}`;

export function QuotesPage() {
  const { organization, projects } = useDashboard();
  const [projectId, setProjectId] = useState('');
  const [mode, setMode] = useState('');
  const [result, setResult] = useState<{ items: Quote[]; pagination: { page: number; pages: number; total: number } }>();
  const [detail, setDetail] = useState<Detail>();
  const [page, setPage] = useState(1);

  const load = () => api<NonNullable<typeof result>>(
    `/organizations/${organization.id}/quotes?page=${page}&pageSize=25${projectId ? `&projectId=${projectId}` : ''}${mode ? `&mode=${mode}` : ''}`,
  ).then(setResult);

  useEffect(() => { void load(); }, [organization.id, projectId, mode, page]);
  const inspect = async (quoteId: string) => setDetail(await api(`/organizations/${organization.id}/quotes/${quoteId}`));

  return <>
    <PageHeader title="Quote History" description="Safe, project-scoped pricing history and explainability." />
    <div className="toolbar">
      <select value={projectId} onChange={(event) => { setProjectId(event.target.value); setPage(1); }}>
        <option value="">All projects</option>
        {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
      </select>
      <select value={mode} onChange={(event) => setMode(event.target.value)}>
        <option value="">TEST + LIVE</option><option>TEST</option><option>LIVE</option>
      </select>
      <span className="muted">{result?.pagination.total ?? 0} quotes</span>
    </div>
    <Card>
      {result?.items.length ? <div className="table-wrap"><table>
        <thead><tr><th>Quote</th><th>Source</th><th>Recommendation</th><th>Pricing</th><th>Product</th><th>Environment</th><th>Status</th><th>Created</th></tr></thead>
        <tbody>{result.items.map((quote) => <tr key={quote.quoteId} className="clickable" onClick={() => void inspect(quote.quoteId)}>
          <td><code>{quote.quoteId.slice(0, 18)}…</code></td>
          <td>{quote.sourceAmount} {quote.sourceCurrency}</td>
          <td><b>₹{quote.localizedAmount}</b></td>
          <td><Status value={quote.pricingMode} /></td>
          <td>{quote.productType ?? '—'}</td>
          <td><Status value={quote.apiMode} /></td>
          <td><Status value={quote.status} /></td>
          <td>{new Date(quote.createdAt).toLocaleString()}</td>
        </tr>)}</tbody>
      </table></div> : <Empty>No quotes match these filters.</Empty>}
      <div className="pagination">
        <button className="button ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
        <span>Page {page} of {result?.pagination.pages || 1}</span>
        <button className="button ghost" disabled={page >= (result?.pagination.pages || 1)} onClick={() => setPage(page + 1)}>Next</button>
      </div>
    </Card>
    {detail && <div className="drawer">
      <button className="drawer-close" onClick={() => setDetail(undefined)}>×</button>
      <div style={{ display: 'flex', gap: 8 }}><Status value={detail.pricingMode} /><Status value={detail.pricingModelVersion} /></div>
      <h2>Quote details</h2>
      <code>{detail.quoteId}</code>
      <div className="detail-price"><span>{detail.source.amount} {detail.source.currency}</span><b>→</b><strong>₹{detail.recommendation.amount}</strong></div>
      <dl>
        <dt>Pricing mode</dt><dd>{detail.pricingMode === 'fx' ? 'Direct FX conversion' : 'Localized recommendation'}</dd>
        <dt>FX baseline</dt><dd>{displayValue(detail.fx.equivalentAmount, '₹')}</dd>
        <dt>FX rate</dt><dd>{displayValue(detail.fx.rate)}</dd>
        {detail.pricingMode === 'localized' && <>
          <dt>Product type</dt><dd>{detail.productType ?? 'Not recorded'}</dd>
          <dt>Affordability factor</dt><dd>{displayValue(detail.adjustments.affordabilityFactor)}</dd>
          <dt>Category factor</dt><dd>{displayValue(detail.adjustments.categoryFactor)}</dd>
          <dt>Effective floor</dt><dd>{displayValue(detail.constraints.effectiveFloor, '₹')}</dd>
          <dt>Effective ceiling</dt><dd>{displayValue(detail.constraints.effectiveCeiling, '₹')}</dd>
          <dt>Recommended range</dt><dd>{detail.recommendation.range.min && detail.recommendation.range.max ? `₹${detail.recommendation.range.min} – ₹${detail.recommendation.range.max}` : 'Not available'}</dd>
        </>}
      </dl>
    </div>}
  </>;
}
