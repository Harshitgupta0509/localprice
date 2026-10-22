import { useEffect, useState } from 'react';
import { ArrowRight, ReceiptText } from 'lucide-react';
import { api } from '../api';
import { useDashboard } from '../components/DashboardLayout';
import { Badge, CopyButton, Dialog, EmptyState, Notice, PageHeader, Panel, Skeleton, errorMessage, formatDateTime, formatNumber } from '../components/Ui';

type NullableValue = string | null;
type Quote = {
  quoteId: string; projectId: string; sourceAmount: string; sourceCurrency: string; localizedAmount: string; localizedCurrency: string;
  productType: string | null; pricingMode: 'LOCALIZED' | 'FX'; pricingModelVersion: string; status: string; apiMode: string; createdAt: string; expiresAt: string;
};
type Detail = {
  quoteId: string; pricingMode: 'localized' | 'fx';
  source: { amount: string; currency: string };
  recommendation: { amount: string; currency: string; range: { min: NullableValue; max: NullableValue } };
  fx: { rate: NullableValue; equivalentAmount: NullableValue; provider: NullableValue };
  adjustments: { affordabilityFactor: NullableValue; categoryFactor: NullableValue };
  constraints: { effectiveFloor: NullableValue; effectiveCeiling: NullableValue };
  productType: string | null; pricingModelVersion: string;
};
type Result = { items: Quote[]; pagination: { page: number; pages: number; total: number } };

const inr = (value: NullableValue) => value === null ? 'Not applied' : `₹${Number(value).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const amount = (value: string, currency: string) => `${Number(value).toLocaleString('en-US', { maximumFractionDigits: 4 })} ${currency}`;

export function QuotesPage() {
  const { organization, projects } = useDashboard();
  const [projectId, setProjectId] = useState('');
  const [mode, setMode] = useState('');
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<Result>();
  const [error, setError] = useState('');
  const [detail, setDetail] = useState<Detail>();
  const [detailError, setDetailError] = useState('');

  useEffect(() => {
    let active = true;
    setResult(undefined); setError('');
    void api<Result>(`/organizations/${organization.id}/quotes?page=${page}&pageSize=25${projectId ? `&projectId=${projectId}` : ''}${mode ? `&mode=${mode}` : ''}`)
      .then((value) => { if (active) setResult(value); })
      .catch((cause) => { if (active) setError(errorMessage(cause, 'Unable to load quotes.')); });
    return () => { active = false; };
  }, [organization.id, projectId, mode, page]);

  const inspect = async (quoteId: string) => {
    setDetailError('');
    try { setDetail(await api<Detail>(`/organizations/${organization.id}/quotes/${quoteId}`)); }
    catch (cause) { setDetailError(errorMessage(cause, 'Unable to load this quote.')); }
  };
  const projectName = (id: string) => projects.find((project) => project.id === id)?.name ?? 'Unknown project';
  const pages = result?.pagination.pages || 1;

  return <>
    <PageHeader title="Quotes" description="Every price your integration requested. Select a quote to see how it was calculated." />
    <div className="toolbar">
      <label className="field inline">Project<select value={projectId} onChange={(event) => { setProjectId(event.target.value); setPage(1); }}>
        <option value="">All projects</option>{projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
      </select></label>
      <label className="field inline">Mode<select value={mode} onChange={(event) => { setMode(event.target.value); setPage(1); }}>
        <option value="">TEST and LIVE</option><option value="TEST">TEST</option><option value="LIVE">LIVE</option>
      </select></label>
      <span className="toolbar-note num">{formatNumber(result?.pagination.total ?? null)} quotes</span>
    </div>
    {error && <Notice tone="bad">{error}</Notice>}
    {detailError && <Notice tone="bad">{detailError}</Notice>}
    <Panel flush>
      {!result && !error ? <Skeleton rows={6} /> : result?.items.length ? <>
        <div className="table-wrap"><table className="interactive">
          <thead><tr><th>Quote</th><th className="right">Price</th><th className="right">INR price</th><th>Mode</th><th>Pricing</th><th>Status</th><th>Created</th></tr></thead>
          <tbody>{result.items.map((quote) => <tr key={quote.quoteId} tabIndex={0} onClick={() => void inspect(quote.quoteId)} onKeyDown={(event) => { if (event.key === 'Enter') void inspect(quote.quoteId); }}>
            <td><code>{quote.quoteId.slice(0, 16)}…</code><small className="cell-sub">{projectName(quote.projectId)}</small></td>
            <td className="right num">{amount(quote.sourceAmount, quote.sourceCurrency)}</td>
            <td className="right num"><strong>{inr(quote.localizedAmount)}</strong></td>
            <td><Badge value={quote.apiMode} /></td>
            <td><Badge value={quote.pricingMode} /></td>
            <td><Badge value={quote.status} /></td>
            <td>{formatDateTime(quote.createdAt)}</td>
          </tr>)}</tbody>
        </table></div>
        <div className="pagination">
          <button className="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
          <span>Page {page} of {pages}</span>
          <button className="button" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</button>
        </div>
      </> : <EmptyState icon={ReceiptText} title={projectId || mode ? 'No quotes match these filters' : 'No quotes yet'}>
        {projectId || mode ? 'Try another project or mode.' : 'Quotes appear here as soon as your backend calls the API.'}
      </EmptyState>}
    </Panel>

    <Dialog open={Boolean(detail)} title="Quote details" onClose={() => setDetail(undefined)} wide>
      {detail && <>
        <div className="copy-line"><code>{detail.quoteId}</code><CopyButton value={detail.quoteId} className="button small" /></div>
        <div className="conversion compact">
          <span className="num from">{amount(detail.source.amount, detail.source.currency)}</span>
          <ArrowRight size={18} aria-hidden="true" />
          <strong className="num to">{inr(detail.recommendation.amount)}</strong>
        </div>
        <ol className="trace">
          <li><span>Pricing mode</span><b>{detail.pricingMode === 'fx' ? 'FX conversion only' : 'Localized for India'} · model {detail.pricingModelVersion}</b></li>
          <li><span>FX rate</span><b className="num">{detail.fx.rate ?? 'Not applied'}</b></li>
          <li><span>Straight conversion</span><b className="num">{inr(detail.fx.equivalentAmount)}</b></li>
          {detail.pricingMode === 'localized' && <>
            <li><span>Product type</span><b>{detail.productType?.replaceAll('_', ' ') ?? 'Not recorded'}</b></li>
            <li><span>India affordability</span><b className="num">{detail.adjustments.affordabilityFactor ?? 'Not applied'}</b></li>
            <li><span>Product category</span><b className="num">{detail.adjustments.categoryFactor ?? 'Not applied'}</b></li>
            <li><span>Floor / ceiling</span><b className="num">{inr(detail.constraints.effectiveFloor)} / {inr(detail.constraints.effectiveCeiling)}</b></li>
            <li><span>Recommended range</span><b className="num">{detail.recommendation.range.min && detail.recommendation.range.max ? `${inr(detail.recommendation.range.min)} – ${inr(detail.recommendation.range.max)}` : 'Not available'}</b></li>
          </>}
          <li className="final"><span>Price to charge after verification</span><b className="num">{inr(detail.recommendation.amount)}</b></li>
        </ol>
      </>}
    </Dialog>
  </>;
}
