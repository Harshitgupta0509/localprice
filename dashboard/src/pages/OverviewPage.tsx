import { useEffect, useState } from 'react';
import { api } from '../api';
import { useDashboard } from '../components/DashboardLayout';
import { Card, PageHeader } from '../components/Ui';

type Overview = { activeProjects: number; quotesCreated: number; requestsThisMonth: number; quoteRequestsThisMonth: number; verificationRequestsThisMonth: number; usageByMode: Record<string, number>; recentActivity: { id: string; action: string; resourceType: string; createdAt: string }[] };
export function OverviewPage() {
  const { organization } = useDashboard(); const [data, setData] = useState<Overview>();
  useEffect(() => { void api<Overview>(`/organizations/${organization.id}/overview`).then(setData); }, [organization.id]);
  const metrics = [['Active projects', data?.activeProjects ?? '—'], ['API requests this month', data?.requestsThisMonth ?? '—'], ['Quotes created', data?.quotesCreated ?? '—'], ['Checkout verifications', data?.verificationRequestsThisMonth ?? '—']];
  return <><PageHeader title="Overview" description={`${organization.name} · ${organization.role}`} /><div className="metric-grid">{metrics.map(([label, value]) => <Card key={label}><small>{label}</small><strong className="metric">{value}</strong></Card>)}</div><div className="two-column"><Card><h2>Environment usage</h2><div className="usage-bars"><div><span>TEST</span><b>{data?.usageByMode.TEST ?? 0}</b></div><div><span>LIVE</span><b>{data?.usageByMode.LIVE ?? 0}</b></div></div></Card><Card><h2>Recent activity</h2><div className="activity-list">{data?.recentActivity.length ? data.recentActivity.map((event) => <div key={event.id}><span className="activity-dot" /><div><strong>{event.action.replaceAll('_', ' ')}</strong><small>{event.resourceType} · {new Date(event.createdAt).toLocaleString()}</small></div></div>) : <p className="muted">Activity will appear as you configure your workspace.</p>}</div></Card></div></>;
}
