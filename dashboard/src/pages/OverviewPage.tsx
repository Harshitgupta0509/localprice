import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, History, Tags } from 'lucide-react';
import { api } from '../api';
import { useDashboard } from '../components/DashboardLayout';
import { EmptyState, Meter, Notice, PageHeader, Panel, Skeleton, errorMessage, formatDate, formatDateTime, formatNumber } from '../components/Ui';

type Overview = { activeProjects: number; quotesCreated: number; requestsThisMonth: number; quoteRequestsThisMonth: number; verificationRequestsThisMonth: number; usageByMode: Record<string, number>; recentActivity: { id: string; action: string; resourceType: string; createdAt: string }[] };
type Quota = { organization: { limit: number; used: number; remaining: number }; periodEnd: string; rateLimit: { requests: number; windowSeconds: number } };

const sentence = (action: string) => action.replaceAll('_', ' ').toLowerCase().replace(/^\w/, (letter) => letter.toUpperCase());

export function OverviewPage() {
  const { organization, projects } = useDashboard();
  const [data, setData] = useState<Overview>();
  const [quota, setQuota] = useState<Quota>();
  const [error, setError] = useState('');

  useEffect(() => {
    setError(''); setData(undefined);
    void Promise.all([
      api<Overview>(`/organizations/${organization.id}/overview`),
      api<Quota>(`/organizations/${organization.id}/quota`),
    ]).then(([overview, currentQuota]) => { setData(overview); setQuota(currentQuota); })
      .catch((cause) => setError(errorMessage(cause, 'Unable to load your workspace.')));
  }, [organization.id]);

  const approved = organization.accessStatus === 'APPROVED';
  const hasKey = projects.some((project) => (project._count?.apiKeys ?? 0) > 0);
  const configOf = (project: (typeof projects)[number]) => (project.pricingConfig ?? {}) as { strategy?: unknown; priceList?: unknown };
  const hasStrategy = projects.some((project) => project.status === 'ACTIVE' && Boolean(configOf(project).strategy));
  const hasPriceList = projects.some((project) => project.status === 'ACTIVE' && Boolean(configOf(project).priceList));
  const steps = [
    { done: Boolean(organization.accessRequestedAt) || approved, title: 'Request access', detail: 'Send your workspace for review', to: '/app' },
    { done: approved, title: 'Get approved', detail: approved ? 'Your workspace can use the API' : 'LocalPrice reviews each workspace by hand', to: '/app' },
    { done: projects.length > 0, title: 'Create a project', detail: 'One per product; it keeps keys, rules and usage together', to: '/app/projects' },
    { done: hasPriceList, title: 'Set your India prices', detail: hasPriceList ? 'Published; checkout charges these prices' : hasStrategy ? 'Saved. Publish so checkout can use them' : 'Enter your plans and see their India prices', to: '/app/pricing' },
    { done: hasKey, title: 'Create a TEST key', detail: 'Hand it to your developer with the quick start', to: '/app/api-keys' },
    { done: (data?.quotesCreated ?? 0) > 0, title: 'Create your first quote', detail: 'Try a price in the Playground, then call the API', to: '/app/playground' },
    { done: (data?.usageByMode.LIVE ?? 0) > 0, title: 'Go live', detail: 'Request LIVE access, then verify each quote at checkout', to: '/app/api-keys' },
  ];
  const doneCount = steps.filter((step) => step.done).length;
  const next = steps.find((step) => !step.done);

  return <>
    <PageHeader title="Overview" description={`How ${organization.name} is doing with LocalPrice this month.`}
      actions={<Link className="button primary" to="/app/playground">Try a price<ArrowRight size={15} aria-hidden="true" /></Link>} />
    {error && <Notice tone="bad" title="Overview could not load">{error}</Notice>}

    {!hasPriceList && <section className="welcome-pricing">
      <div>
        <span className="eyebrow">{hasStrategy ? 'Almost there' : 'Start here'}</span>
        <h2>{hasStrategy ? 'Publish your India prices' : 'Enter your plans. See your India prices.'}</h2>
        <p>{hasStrategy
          ? 'Your plans and India discount are saved. Publish them to lock today’s exchange rate; checkout then charges exactly those prices.'
          : 'Type in the prices you charge today, pick how much cheaper India should be, and we work out every rupee price, GST included. Takes about two minutes; nothing goes live until you publish.'}</p>
      </div>
      <div className="welcome-sample" aria-hidden="true">
        <span><small>Pro · $29/mo</small><strong>₹999</strong></span>
        <span><small>Team · $99/mo</small><strong>₹2,999</strong></span>
      </div>
      <Link className="button primary" to={projects.length ? '/app/pricing' : '/app/projects'}>{projects.length ? hasStrategy ? 'Review and publish' : 'Set up India prices' : 'Create your first project'}<Tags size={15} aria-hidden="true" /></Link>
    </section>}

    <div className="overview-grid">
      <Panel title="Get LocalPrice running" description={doneCount === steps.length ? 'Setup is complete. Your integration is live.' : `${doneCount} of ${steps.length} steps done${next ? ` · next: ${next.title.toLowerCase()}` : ''}`}
        className="setup-panel">
        <ol className="steps">
          {steps.map((step, index) => <li key={step.title} className={step.done ? 'done' : step === next ? 'current' : ''}>
            <Link to={step.to}>
              <span className="step-mark" aria-hidden="true">{step.done ? <Check size={14} strokeWidth={3} /> : index + 1}</span>
              <span><strong>{step.title}</strong><small>{step.detail}</small></span>
              {step === next && <ArrowRight size={16} className="step-go" aria-hidden="true" />}
            </Link>
          </li>)}
        </ol>
      </Panel>

      <Panel title="This month" description={quota ? `Free quota resets ${formatDate(quota.periodEnd)}` : 'Loading usage…'} actions={<Link className="text-link" to="/app/usage">Details</Link>}>
        {!quota ? <Skeleton rows={4} /> : <>
          <div className="quota-figure">
            <strong className="num">{formatNumber(quota.organization.used)}</strong>
            <span>of {formatNumber(quota.organization.limit)} free operations used</span>
          </div>
          <Meter used={quota.organization.used} limit={quota.organization.limit} label="Monthly operations used" />
          <dl className="stat-list">
            <div><dt>Quotes created</dt><dd className="num">{formatNumber(data?.quoteRequestsThisMonth)}</dd></div>
            <div><dt>Checkout verifications</dt><dd className="num">{formatNumber(data?.verificationRequestsThisMonth)}</dd></div>
            <div><dt>TEST requests</dt><dd className="num">{formatNumber(data?.usageByMode.TEST ?? 0)}</dd></div>
            <div><dt>LIVE requests</dt><dd className="num">{formatNumber(data?.usageByMode.LIVE ?? 0)}</dd></div>
          </dl>
          <p className="hint">Only successful quote creations and verifications count. Short-term limit: {quota.rateLimit.requests} requests per {quota.rateLimit.windowSeconds} seconds per project and key mode.</p>
        </>}
      </Panel>
    </div>

    <Panel title="Recent activity" description="Changes made in this workspace, newest first." flush>
      {!data ? <Skeleton rows={3} /> : data.recentActivity.length ? <ul className="activity">
        {data.recentActivity.map((event) => <li key={event.id}><span className="activity-dot" aria-hidden="true" /><span><strong>{sentence(event.action)}</strong><small>{event.resourceType.toLowerCase()}</small></span><time>{formatDateTime(event.createdAt)}</time></li>)}
      </ul> : <EmptyState icon={History} title="No activity yet">Creating projects, keys and pricing rules will show up here.</EmptyState>}
    </Panel>
  </>;
}
