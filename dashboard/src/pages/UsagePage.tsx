import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { api } from '../api';
import { useDashboard } from '../components/DashboardLayout';
import { Breakdown, DailyChart } from '../components/Breakdown';
import { Meter, Notice, PageHeader, Panel, Skeleton, formatDateTime, formatNumber } from '../components/Ui';

type Counter = { limit: number; used: number; remaining: number };
type Analytics = {
  creations: number; verifications: number; thisMonth: number; activeProjects: number;
  pricingModes: Record<string, number>; currencies: Record<string, number>; categories: Record<string, number>;
  daily: Record<string, number>; repeatProjects: Record<string, number>; activeProjectsByWeek: Record<string, number>;
  returningOrganizations7d: number; returningOrganizations30d: number; funnel: Record<string, number>;
  quoteBehavior: { verificationRate: number; uniqueVerified: number; expiredUnverified: number; retrieved: number };
  http: { requests: number; errors: number; errorRate: number; averageLatencyMs: number; outcomes: Record<string, number> };
  quota: { accessStatus: string; periodEnd: string; organization: Counter; projects: (Counter & { id: string; name: string })[]; rateLimit: { requests: number; windowSeconds: number } };
  recent: { id: string; operation: string; pricingMode: string; sourceCurrency: string; apiMode: string; createdAt: string }[];
};

export function UsagePage() {
  const { organization } = useDashboard();
  const [data, setData] = useState<Analytics>();
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let current = true; setData(undefined); setError('');
    void api<Analytics>(`/organizations/${organization.id}/analytics`).then(value => { if (current) setData(value); })
      .catch(() => { if (current) setError('Usage could not be loaded. Try refreshing.'); });
    return () => { current = false; };
  }, [organization.id, revision]);
  const quota = data?.quota;

  return <>
    <PageHeader title="Usage" description="Your free quota this month, and how your integration has behaved over the last 90 days."
      actions={<button className="button" onClick={() => setRevision(value => value + 1)}><RefreshCw size={15} aria-hidden="true" />Refresh</button>} />
    {error && <Notice tone="bad">{error}</Notice>}
    {!data && !error && <Panel><Skeleton rows={6} /></Panel>}
    {data && quota && <>
      <Panel title="Free quota this month" description={`Resets ${formatDateTime(quota.periodEnd)} (UTC month). TEST and LIVE share it.`}>
        <div className="quota-figure">
          <strong className="num">{formatNumber(quota.organization.used)}</strong>
          <span>of {formatNumber(quota.organization.limit)} operations used · {formatNumber(quota.organization.remaining)} left</span>
        </div>
        <Meter used={quota.organization.used} limit={quota.organization.limit} label="Workspace quota used" />
        {quota.projects.length > 0 && <div className="table-wrap spaced"><table>
          <thead><tr><th>Project</th><th className="meter-col">Used</th><th className="right">Used</th><th className="right">Limit</th></tr></thead>
          <tbody>{quota.projects.map(project => <tr key={project.id}>
            <td>{project.name}</td>
            <td className="meter-col"><Meter used={project.used} limit={project.limit} label={`${project.name} quota used`} /></td>
            <td className="right num">{formatNumber(project.used)}</td>
            <td className="right num">{formatNumber(project.limit)}</td>
          </tr>)}</tbody>
        </table></div>}
        <p className="hint">Counted: successful quote creations and verifications. Not counted: retries with the same idempotency key, quote lookups, failed requests and dashboard use. Short-term limit: {quota.rateLimit.requests} requests per {quota.rateLimit.windowSeconds} seconds per project and key mode.</p>
      </Panel>

      <Panel title="Last 90 days">
        <dl className="kpis">
          <div><dt>Quotes created</dt><dd className="num">{formatNumber(data.creations)}</dd></div>
          <div><dt>Verified at checkout</dt><dd className="num">{formatNumber(data.verifications)}</dd></div>
          <div><dt>Verification rate</dt><dd className="num">{data.quoteBehavior.verificationRate.toFixed(1)}%</dd></div>
          <div><dt>Expired unverified</dt><dd className="num">{formatNumber(data.quoteBehavior.expiredUnverified)}</dd></div>
          <div><dt>API requests</dt><dd className="num">{formatNumber(data.http.requests)}</dd></div>
          <div><dt>Error rate</dt><dd className="num">{data.http.errorRate.toFixed(1)}%</dd></div>
          <div><dt>Average latency</dt><dd className="num">{data.http.averageLatencyMs.toFixed(0)} ms</dd></div>
          <div><dt>Active projects</dt><dd className="num">{formatNumber(data.activeProjects)}</dd></div>
        </dl>
        <h3 className="subhead">Successful operations per day</h3>
        <DailyChart values={data.daily} />
      </Panel>

      <div className="grid-2">
        <Panel title="Request outcomes"><Breakdown values={data.http.outcomes} /></Panel>
        <Panel title="Pricing modes"><Breakdown values={data.pricingModes} /></Panel>
        <Panel title="Source currencies"><Breakdown values={data.currencies} /></Panel>
        <Panel title="Product types"><Breakdown values={data.categories} empty="No localized quotes yet." /></Panel>
      </div>

      <Panel title="Recent successful operations" flush>
        {data.recent.length ? <div className="table-wrap"><table>
          <thead><tr><th>Operation</th><th>Pricing</th><th>Currency</th><th>Mode</th><th>Time</th></tr></thead>
          <tbody>{data.recent.map(row => <tr key={row.id}><td>{row.operation === 'QUOTE_VERIFY' ? 'Verify quote' : 'Create quote'}</td><td>{row.pricingMode.toLowerCase()}</td><td>{row.sourceCurrency}</td><td>{row.apiMode}</td><td>{formatDateTime(row.createdAt)}</td></tr>)}</tbody>
        </table></div> : <p className="hint pad">No successful operations yet.</p>}
      </Panel>
      <p className="hint">Request metrics are best effort. Quota and successful operations are recorded with each request and are exact.</p>
    </>}
  </>;
}
