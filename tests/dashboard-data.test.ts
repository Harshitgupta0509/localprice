import { Prisma } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  quotes: [] as any[],
  quoteFindArgs: [] as any[],
  usage: [] as any[],
  projects: new Map<string, any>(),
}));

vi.mock('../src/lib/prisma.js', () => ({
  prisma: {
    quote: {
      count: vi.fn(async ({ where }) => state.quotes.filter((quote) => quote.organizationId === where.project.organizationId && (!where.projectId || quote.projectId === where.projectId)).length),
      findMany: vi.fn(async (args) => {
        state.quoteFindArgs.push(args);
        return state.quotes
          .filter((quote) => quote.organizationId === args.where.project.organizationId && (!args.where.projectId || quote.projectId === args.where.projectId))
          .slice(args.skip, args.skip + args.take);
      }),
      findFirst: vi.fn(async ({ where }) => state.quotes.find((quote) => quote.publicId === where.publicId && quote.organizationId === where.project.organizationId) ?? null),
    },
    apiUsageDaily: {
      findMany: vi.fn(async ({ where }) => state.usage.filter((day) => day.organizationId === where.project.organizationId && (!where.projectId || day.projectId === where.projectId))),
    },
    $transaction: vi.fn(async (operations) => Promise.all(operations)),
  },
}));

const { listQuotes, getQuoteDetail } = await import('../src/services/dashboard.service.js');
const quote = (number: number, organizationId: string, projectId: string) => ({
  id: `id-${number}`, publicId: `quote_${String(number).padStart(24, '0')}`, organizationId, projectId,
  sourceAmount: new Prisma.Decimal(49), sourceCurrency: 'USD', localizedAmount: new Prisma.Decimal(1499), localizedCurrency: 'INR',
  productType: 'saas', pricingMode: 'LOCALIZED', pricingModelVersion: 'v1', status: 'ACTIVE', apiMode: 'TEST', createdAt: new Date(`2026-08-${String(30-number).padStart(2,'0')}T00:00:00Z`), expiresAt: new Date('2026-09-01T00:00:00Z'),
  rangeMin: new Prisma.Decimal(1299), rangeMax: new Prisma.Decimal(1699), fxRate: new Prisma.Decimal('87.75'), fxEquivalentAmount: new Prisma.Decimal(4300), fxProvider: 'mock',
  affordabilityFactor: new Prisma.Decimal('.35'), categoryFactor: new Prisma.Decimal(1), effectiveFloor: new Prisma.Decimal(999), effectiveCeiling: new Prisma.Decimal(3000),
});

beforeEach(() => { state.quotes.length = 0; state.quoteFindArgs.length = 0; state.usage.length = 0; state.projects.clear(); });

describe('dashboard quote history and usage', () => {
  it('scopes quote history to the organization and paginates', async () => {
    state.quotes.push(quote(1, 'org-a', 'project-a'), quote(2, 'org-a', 'project-a'), quote(3, 'org-b', 'project-b'));
    const result = await listQuotes('org-a', { page: 2, pageSize: 1 });
    expect(result.items).toHaveLength(1);
    expect(result.pagination).toEqual({ page: 2, pageSize: 1, total: 2, pages: 2 });
    expect(state.quoteFindArgs[0]).toMatchObject({ skip: 1, take: 1 });
  });

  it('applies project filters without escaping organization scope', async () => {
    state.quotes.push(quote(1, 'org-a', 'project-a'), quote(2, 'org-a', 'project-b'));
    const result = await listQuotes('org-a', { projectId: 'project-b', page: 1, pageSize: 25 });
    expect(result.items[0]!.projectId).toBe('project-b');
    expect(state.quoteFindArgs[0]!.where).toMatchObject({ project: { organizationId: 'org-a' }, projectId: 'project-b' });
  });

  it('returns explainability only for a quote in the organization', async () => {
    const own = quote(1, 'org-a', 'project-a'); state.quotes.push(own);
    const detail = await getQuoteDetail('org-a', own.publicId);
    expect(detail.recommendation.amount).toBe('1499.00');
    expect(detail.adjustments.affordabilityFactor).toBe('0.350000');
    expect(detail.pricingMode).toBe('localized');
    await expect(getQuoteDetail('org-b', own.publicId)).rejects.toMatchObject({ code: 'RESOURCE_NOT_FOUND' });
  });


});
