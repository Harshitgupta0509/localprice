import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useDashboard } from '../components/DashboardLayout';
import { Card, ErrorNotice, PageHeader, Status } from '../components/Ui';

type Overview = { activeProjects: number; quotesCreated: number; requestsThisMonth: number; quoteRequestsThisMonth: number; verificationRequestsThisMonth: number; usageByMode: Record<string, number>; recentActivity: { id: string; action: string; resourceType: string; createdAt: string }[] };
type Quota = { organization: { limit: number; used: number; remaining: number }; periodEnd: string; rateLimit: { requests: number; windowSeconds: number } };

export function OverviewPage() {
  const { organization, projects } = useDashboard();
  const [data, setData] = useState<Overview>();
  const [quota, setQuota] = useState<Quota>();
  const [error, setError] = useState('');

  useEffect(() => {
    setError('');
    void Promise.all([
      api<Overview>(`/organizations/${organization.id}/overview`),
      api<Quota>(`/organizations/${organization.id}/quota`),
    ]).then(([overview, currentQuota]) => { setData(overview); setQuota(currentQuota); })
      .catch((cause) => setError(cause instanceof Error ? cause.message : 'Unable to load your workspace.'));
  }, [organization.id]);

  const percent = quota?.organization.limit ? Math.min(100, (quota.organization.used / quota.organization.limit) * 100) : 0;
  const steps = [
    { complete: Boolean(organization.accessRequestedAt) || organization.accessStatus === 'APPROVED', title: 'Submit access request', detail: organization.accessRequestedAt ? 'Application received' : 'Send your workspace for review', href: '/app' },
    { complete: organization.accessStatus === 'APPROVED', title: 'Owner approval', detail: organization.accessStatus === 'APPROVED' ? 'Access approved' : 'Waiting for LocalPrice review', href: '/app' },
    { complete: projects.length > 0, title: 'Create a project', detail: projects.length ? `${projects.length} project${projects.length === 1 ? '' : 's'} ready` : 'Separate keys and pricing configuration', href: '/app/projects' },
    { complete: projects.some((project) => (project._count?.apiKeys ?? 0) > 0), title: 'Create an API key', detail: organization.accessStatus === 'APPROVED' ? 'Generate a TEST key to integrate' : 'Available after approval', href: '/app/api-keys' },
  ];

  return <>
    <PageHeader title={`Welcome back${organization.name ? `, ${organization.name}` : ''}`} description="Your regional pricing workspace, access status, and API activity." action={<Status value={organization.accessStatus} />} />
    {error && <ErrorNotice message={error} />}
    <div className="metric-grid client-metrics">
      <Card><small>Monthly operations</small><strong className="metric">{quota?.organization.used.toLocaleString() ?? '—'}<small> / {quota?.organization.limit.toLocaleString() ?? '—'}</small></strong><div className="mini-progress"><i style={{ transform: `scaleX(${percent / 100})` }} /></div><span>{quota?.organization.remaining.toLocaleString() ?? '—'} remaining</span></Card>
      <Card><small>Active projects</small><strong className="metric">{data?.activeProjects ?? '—'}</strong><span>Each project has isolated keys</span></Card>
      <Card><small>Quotes created</small><strong className="metric">{data?.quotesCreated ?? '—'}</strong><span>Verified regional prices</span></Card>
      <Card><small>Checkout verifications</small><strong className="metric">{data?.verificationRequestsThisMonth ?? '—'}</strong><span>This calendar month</span></Card>
    </div>
    <div className="client-overview-grid">
      <Card className="getting-started-card"><div className="row between"><div><span className="eyebrow">Integration path</span><h2>Get LocalPrice running</h2></div><a className="button" href="/docs/#quickstart" target="_blank" rel="noreferrer">Open quick start</a></div><div className="setup-steps">{steps.map((step, index) => <Link className="setup-step" to={step.href} key={step.title}><span className={step.complete ? 'step-index complete' : 'step-index'}>{step.complete ? '✓' : index + 1}</span><div><strong>{step.title}</strong><small>{step.detail}</small></div><span className="step-arrow">→</span></Link>)}</div></Card>
      <Card><span className="eyebrow">Environments</span><h2>API activity</h2><div className="environment-row"><span><i className="environment-dot test" />TEST</span><strong>{data?.usageByMode.TEST ?? 0}</strong></div><div className="environment-row"><span><i className="environment-dot live" />LIVE</span><strong>{data?.usageByMode.LIVE ?? 0}</strong></div><p className="rate-note">Short-term limit: {quota?.rateLimit.requests ?? '—'} requests per {quota?.rateLimit.windowSeconds ?? '—'} seconds.</p></Card>
    </div>
    <Card><div className="row between"><div><span className="eyebrow">Audit trail</span><h2>Recent workspace activity</h2></div></div><div className="activity-list">{data?.recentActivity.length ? data.recentActivity.map((event) => <div key={event.id}><span className="activity-dot" /><div><strong>{event.action.replaceAll('_', ' ')}</strong><small>{event.resourceType} · {new Date(event.createdAt).toLocaleString()}</small></div></div>) : <p className="muted">Activity will appear as you configure your workspace.</p>}</div></Card>
  </>;
}
