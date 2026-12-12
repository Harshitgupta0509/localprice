import { beforeEach, describe, expect, it, vi } from 'vitest';

const { state, sent } = vi.hoisted(() => ({
  state: {
    project: {} as Record<string, any>,
    audits: [] as string[],
    verifiedTestQuotes: 0,
  },
  sent: [] as { to: string[]; subject: string }[],
}));

vi.mock('../src/lib/mailer.js', () => ({ sendEmail: vi.fn(async (email: { to: string[]; subject: string }) => { sent.push(email); return true; }) }));

vi.mock('../src/lib/prisma.js', () => {
  const tx = {
    $queryRaw: vi.fn(async () => []),
    project: {
      findFirst: vi.fn(async () => ({ ...state.project })),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => { Object.assign(state.project, data); return { ...state.project }; }),
    },
    accessAudit: { create: vi.fn(async ({ data }: { data: { action: string } }) => { state.audits.push(data.action); return data; }) },
  };
  return {
    prisma: {
      ...tx,
      $transaction: vi.fn(async (run: (client: typeof tx) => unknown) => run(tx)),
      quote: { count: vi.fn(async () => state.verifiedTestQuotes) },
      auditEvent: { create: vi.fn(async ({ data }: { data: { action: string } }) => { state.audits.push(data.action); return data; }) },
      organizationMembership: { findMany: vi.fn(async () => [{ user: { email: 'owner@seller.test' } }]) },
    },
  };
});

const live = await import('../src/services/live-access.service.js');
const ORG = '10000000-0000-4000-8000-0000000000aa';
const PROJECT = '20000000-0000-4000-8000-0000000000aa';
const request = { website: 'https://seller.test', product: 'An AI writing tool for students', monthlyVolume: '1k_10k' as const };
const published = { defaultProductType: 'saas', priceList: { strategyVersion: 1, plans: [] } };

beforeEach(() => {
  state.project = {
    id: PROJECT, name: 'Writer Pro', organizationId: ORG, status: 'ACTIVE', disabledByAdmin: false, pricingConfig: published,
    liveStatus: 'NOT_REQUESTED', liveRequest: null, liveRequestedAt: null, liveDecidedAt: null, liveDecisionNote: null, requireBuyerCountry: false,
    organization: { accessStatus: 'APPROVED', name: 'Seller Co' },
  };
  state.audits = [];
  state.verifiedTestQuotes = 0;
  sent.length = 0;
});

describe('LIVE access', () => {
  it('lets TEST through and blocks LIVE until approved', () => {
    expect(() => live.assertLiveAllowed('NOT_REQUESTED', 'TEST')).not.toThrow();
    expect(() => live.assertLiveAllowed('APPROVED', 'LIVE')).not.toThrow();
    expect(() => live.assertLiveAllowed('REQUESTED', 'LIVE')).toThrow(expect.objectContaining({ code: 'LIVE_ACCESS_REQUIRED' }));
    expect(() => live.assertLiveAllowed('SUSPENDED', 'LIVE')).toThrow(expect.objectContaining({ code: 'LIVE_ACCESS_SUSPENDED' }));
  });

  it('needs published prices before a request', async () => {
    state.project.pricingConfig = { defaultProductType: 'saas' };
    expect((await live.getLiveAccess(ORG, PROJECT)).canRequest).toBe(false);
    await expect(live.requestLiveAccess(ORG, PROJECT, request, 'user')).rejects.toMatchObject({ code: 'PRICES_NOT_READY' });
  });

  it('records a request, tells the owner, and refuses duplicates', async () => {
    const result = await live.requestLiveAccess(ORG, PROJECT, request, 'user');
    expect(result.status).toBe('REQUESTED');
    expect(state.audits).toContain('LIVE_ACCESS_REQUESTED');
    expect(sent.at(-1)?.subject).toContain('LIVE access requested');
    await expect(live.requestLiveAccess(ORG, PROJECT, request, 'user')).rejects.toMatchObject({ code: 'LIVE_ACCESS_ALREADY_REQUESTED' });
  });

  it('approves, suspends and re-approves, emailing the seller each time', async () => {
    await live.requestLiveAccess(ORG, PROJECT, request, 'user');
    await live.decideLiveAccess(ORG, PROJECT, { decision: 'APPROVED' }, 'owner@localprice.test');
    expect(state.project.liveStatus).toBe('APPROVED');
    expect(sent.at(-1)).toMatchObject({ to: ['owner@seller.test'] });
    expect(sent.at(-1)?.subject).toContain('approved for LIVE');
    await live.decideLiveAccess(ORG, PROJECT, { decision: 'SUSPENDED', note: 'Chargebacks' }, 'owner@localprice.test');
    expect(state.project).toMatchObject({ liveStatus: 'SUSPENDED', liveDecisionNote: 'Chargebacks' });
    await expect(live.requestLiveAccess(ORG, PROJECT, request, 'user')).rejects.toMatchObject({ code: 'LIVE_ACCESS_SUSPENDED' });
    await live.decideLiveAccess(ORG, PROJECT, { decision: 'APPROVED' }, 'owner@localprice.test');
    expect(state.audits.filter((action) => /^LIVE_(APPROVED|SUSPENDED|REJECTED)$/.test(action))).toEqual(['LIVE_APPROVED', 'LIVE_SUSPENDED', 'LIVE_APPROVED']);
  });

  it('rejects with a reason and lets the seller ask again', async () => {
    await live.requestLiveAccess(ORG, PROJECT, request, 'user');
    await live.decideLiveAccess(ORG, PROJECT, { decision: 'REJECTED', note: 'Website is not live yet' }, 'owner@localprice.test');
    expect(sent.at(-1)?.subject).toContain('needs changes');
    await expect(live.decideLiveAccess(ORG, PROJECT, { decision: 'SUSPENDED', note: 'x' }, 'owner@localprice.test')).rejects.toMatchObject({ code: 'LIVE_ACCESS_STATE_CHANGED' });
    expect((await live.requestLiveAccess(ORG, PROJECT, request, 'user')).status).toBe('REQUESTED');
  });
});
