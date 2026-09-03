import { useEffect, useState } from 'react';
import { api } from '../api';
import { useDashboard } from '../components/DashboardLayout';
import { Card, ErrorNotice, PageHeader, Status } from '../components/Ui';
import { Breakdown } from '../components/Breakdown';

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
  const [data, setData] = useState<Analytics>(), [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let current = true; setData(undefined); setError('');
    void api<Analytics>(`/organizations/${organization.id}/analytics`).then(value => { if (current) setData(value); })
      .catch(() => { if (current) setError('Unable to load analytics. Please retry.'); });
    return () => { current = false; };
  }, [organization.id, revision]);
  const quota = data?.quota;
  return <>
    <PageHeader title="Usage & Analytics" description="Early Access · successful operations, integration depth, and remaining capacity."
      action={<button className="button" onClick={() => setRevision(value => value + 1)}>Refresh</button>} />
    {error && <ErrorNotice message={error} />}
    {!data && !error && <p role="status">Loading usage…</p>}
    {data && quota && <>
      <Card><div className="row between"><h2>Monthly Early Access quota</h2><Status value={quota.accessStatus} /></div>
        <strong className="metric">{quota.organization.used.toLocaleString()} / {quota.organization.limit.toLocaleString()}</strong>
        <progress className="quota-progress" aria-label="Monthly quota used" value={Math.min(quota.organization.used, quota.organization.limit)} max={Math.max(1, quota.organization.limit)} />
        <p>{quota.organization.remaining.toLocaleString()} operations remaining · Resets {new Date(quota.periodEnd).toLocaleString()} (UTC calendar month)</p>
        <p className="muted">Successful creations and verifications count. TEST and LIVE share this quota. Replays, retrievals, failures, and dashboard traffic do not consume it.</p>
        <p className="muted">Separate short-term limit: {quota.rateLimit.requests} requests / {quota.rateLimit.windowSeconds}s per project and environment.</p>
        <div className="table-wrap"><table><thead><tr><th>Project</th><th>Used</th><th>Limit</th><th>Remaining</th></tr></thead><tbody>{quota.projects.map(p => <tr key={p.id}><td>{p.name}</td><td>{p.used.toLocaleString()}</td><td>{p.limit.toLocaleString()}</td><td>{p.remaining.toLocaleString()}</td></tr>)}</tbody></table></div>
      </Card>
      <p className="muted">Analytics below cover the last 90 days. HTTP metrics are best effort; successful operations and quota are transactionally recorded.</p>
      <div className="metric-grid">{[['HTTP requests', data.http.requests.toLocaleString()], ['Quotes created', data.creations.toLocaleString()], ['Successful verifications', data.verifications.toLocaleString()], ['Quote verification rate', data.quoteBehavior.verificationRate.toFixed(1) + '%'], ['Active projects', data.activeProjects], ['Error rate', data.http.errorRate.toFixed(1) + '%'], ['Average API latency', data.http.averageLatencyMs.toFixed(0) + ' ms'], ['Expired before verification', data.quoteBehavior.expiredUnverified]].map(([label, value]) => <Card key={label}><small>{label}</small><strong className="metric">{value}</strong></Card>)}</div>
      <div className="two-column"><Breakdown title="Pricing modes" values={data.pricingModes} /><Breakdown title="Source currencies" values={data.currencies} /><Breakdown title="Localized categories" values={data.categories} /><Breakdown title="HTTP outcomes" values={data.http.outcomes} /><Breakdown title="Repeat project usage" values={data.repeatProjects} /><Breakdown title="Integration funnel · projects" values={data.funnel} /><Breakdown title="Daily successful operations" values={data.daily} /><Breakdown title="Weekly active projects" values={data.activeProjectsByWeek} /></div>
      <Card><h2>Returning organizations</h2><p>7-day: {data.returningOrganizations7d} · 30-day: {data.returningOrganizations30d}</p><p className="muted">Activity during the window and before it, within available 90-day history. Verification indicates integration—not proof of payment.</p></Card>
      <Card><h2>Recent successful operations</h2><div className="table-wrap"><table><thead><tr><th>Operation</th><th>Pricing mode</th><th>Currency</th><th>Environment</th><th>Time</th></tr></thead><tbody>{data.recent.map(row => <tr key={row.id}><td>{row.operation}</td><td>{row.pricingMode}</td><td>{row.sourceCurrency}</td><td>{row.apiMode}</td><td>{new Date(row.createdAt).toLocaleString()}</td></tr>)}</tbody></table>{!data.recent.length && <p>No successful operations yet.</p>}</div></Card>
    </>}
  </>;
}
