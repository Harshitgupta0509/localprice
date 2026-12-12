import { Prisma, type Quote } from '@prisma/client';
import { Decimal } from 'decimal.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getRateMock, state } = vi.hoisted(() => ({
  getRateMock: vi.fn(),
  state: {
    project: { id: '', organizationId: '', status: 'ACTIVE', pricingConfig: null as unknown, updatedAt: new Date(0) },
    quotes: new Map<string, Quote>(),
    audits: [] as { action: string }[],
  },
}));

vi.mock('../src/services/fx/cached-fx.provider.js', () => ({ fxProvider: { getRate: getRateMock } }));

const decimalFields = ['sourceAmount', 'localizedAmount', 'fxRate', 'fxEquivalentAmount', 'affordabilityFactor', 'categoryFactor',
  'rawRecommendedAmount', 'effectiveFloor', 'effectiveCeiling', 'rangeMin', 'rangeMax', 'sellerCostFxRate'] as const;

vi.mock('../src/lib/prisma.js', () => ({
  prisma: {
    project: {
      findUnique: vi.fn(async () => ({ ...state.project })),
      findFirst: vi.fn(async () => ({ ...state.project })),
      updateMany: vi.fn(async ({ where, data }: { where: { updatedAt: Date }; data: { pricingConfig: unknown } }) => {
        if (where.updatedAt.getTime() !== state.project.updatedAt.getTime()) return { count: 0 };
        state.project.pricingConfig = data.pricingConfig;
        state.project.updatedAt = new Date(state.project.updatedAt.getTime() + 1000);
        return { count: 1 };
      }),
    },
    auditEvent: { create: vi.fn(async ({ data }: { data: { action: string } }) => { state.audits.push(data); return data; }) },
    quote: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const normalized: Record<string, unknown> = { ...data };
        for (const field of decimalFields) {
          if (normalized[field] != null) normalized[field] = new Prisma.Decimal(normalized[field] as Prisma.Decimal.Value);
        }
        const quote = { ...normalized, id: crypto.randomUUID() } as unknown as Quote;
        state.quotes.set(quote.publicId, quote);
        return quote;
      }),
      findFirst: vi.fn(async ({ where }: { where: { publicId: string } }) => state.quotes.get(where.publicId) ?? null),
    },
  },
}));

const strategyService = await import('../src/services/pricing-strategy.service.js');
const quoteService = await import('../src/services/quote.service.js');
const { strategyInputSchema } = await import('../src/schemas/strategy.schema.js');

const rates: Record<string, string> = { USD: '84.7', EUR: '91.8' };
const ORG = '10000000-0000-4000-8000-0000000000aa';
const PROJECT = '20000000-0000-4000-8000-0000000000aa';
const USER = '30000000-0000-4000-8000-0000000000aa';
const auth = { organizationId: ORG, projectId: PROJECT, apiKeyId: 'key', apiMode: 'TEST' as const };

const input = strategyInputSchema.parse({
  productType: 'saas',
  discountPercent: 65,
  taxDisplay: 'inclusive',
  plans: [
    { id: 'starter', name: 'Starter', amount: 9, currency: 'USD', interval: 'month' },
    { id: 'pro', name: 'Pro', amount: 29, currency: 'USD', interval: 'month' },
    { id: 'pro-annual', name: 'Pro annual', amount: 290, currency: 'USD', interval: 'year', annualOf: 'pro' },
  ],
});

beforeEach(() => {
  state.project = { id: PROJECT, organizationId: ORG, status: 'ACTIVE', pricingConfig: { defaultProductType: 'saas' }, updatedAt: new Date(0) };
  state.quotes.clear();
  state.audits = [];
  getRateMock.mockReset();
  getRateMock.mockImplementation(async (currency: string) => ({
    sourceCurrency: currency, targetCurrency: 'INR', rate: new Decimal(rates[currency]!), provider: 'frankfurter', asOf: new Date('2026-12-01T00:00:00Z'),
  }));
});

describe('pricing strategy lifecycle', () => {
  it('saves versions, keeps v1 rules, and refuses stale edits', async () => {
    const saved = await strategyService.saveStrategy(ORG, PROJECT, input, 0, USER);
    expect(saved.strategy.version).toBe(1);
    expect(saved.preview.map((plan) => plan.price.amount)).toEqual(['299.00', '999.00', '9999.00']);
    expect((state.project.pricingConfig as Record<string, unknown>).defaultProductType).toBe('saas');
    await expect(strategyService.saveStrategy(ORG, PROJECT, input, 0, USER)).rejects.toMatchObject({ code: 'STRATEGY_CHANGED' });
    const second = await strategyService.saveStrategy(ORG, PROJECT, { ...input, discountPercent: 50 }, 1, USER);
    expect(second.strategy.version).toBe(2);
    const state2 = await strategyService.getStrategyState(PROJECT);
    expect(state2.history.map((entry) => entry.version)).toEqual([1]);
    expect(state.audits.map((entry) => entry.action)).toEqual(['PRICING_STRATEGY_SAVED', 'PRICING_STRATEGY_SAVED']);
  });

  it('rejects rules it cannot satisfy before saving them', async () => {
    const broken = { ...input, plans: [{ id: 'tiny', name: 'Tiny', amount: 1, currency: 'USD' as const, interval: 'month' as const, minimumPriceINR: 5000 }] };
    await expect(strategyService.saveStrategy(ORG, PROJECT, broken, 0, USER)).rejects.toMatchObject({ statusCode: 422, code: 'STRATEGY_CONFLICT' });
    expect(state.audits).toHaveLength(0);
  });

  it('rolls back by creating a new version with old contents', async () => {
    await strategyService.saveStrategy(ORG, PROJECT, input, 0, USER);
    await strategyService.saveStrategy(ORG, PROJECT, { ...input, discountPercent: 40 }, 1, USER);
    const rolled = await strategyService.rollbackStrategy(ORG, PROJECT, 1, 2, USER);
    expect(rolled.strategy.version).toBe(3);
    expect(rolled.strategy.discountPercent).toBe(65);
  });

  it('publishes a rate-locked price list and reports drift', async () => {
    await strategyService.saveStrategy(ORG, PROJECT, input, 0, USER);
    await expect(strategyService.publishPriceList(ORG, PROJECT, 5, USER)).rejects.toMatchObject({ code: 'STRATEGY_CHANGED' });
    const { priceList } = await strategyService.publishPriceList(ORG, PROJECT, 1, USER);
    expect(priceList.rates.USD?.rate).toBe('84.7');
    expect(priceList.plans.find((plan) => plan.planId === 'pro')?.price).toMatchObject({ amount: '999.00', net: '846.61', gst: '152.39' });

    rates.USD = '89.5';
    const drift = await strategyService.getPriceListDrift(PROJECT);
    rates.USD = '84.7';
    expect(drift.published).toBe(true);
    if (drift.published) {
      expect(drift.largestChangePercent).toBe('5.67');
      expect(drift.repricingRecommended).toBe(true);
    }
  });
});

describe('quotes under a strategy', () => {
  it('quotes a published plan at exactly the published price and verifies it', async () => {
    await strategyService.saveStrategy(ORG, PROJECT, input, 0, USER);
    await strategyService.publishPriceList(ORG, PROJECT, 1, USER);
    rates.USD = '95'; // today's rate moved; the locked price must not.
    const quote = await quoteService.createQuote({ planId: 'pro', targetMarket: 'IN' }, auth);
    rates.USD = '84.7';
    expect(quote.localizedAmount).toBe('999.00');
    expect(quote.pricingModelVersion).toBe('v2-plan');
    expect(quote.strategy).toMatchObject({ version: 1, planId: 'pro', rateLocked: true, taxDisplay: 'inclusive' });
    const verified = await quoteService.verifyQuote(quote.quoteId, auth);
    expect(verified.checkout).toEqual({ amount: '999.00', currency: 'INR' });
  });

  it('refuses plan quotes before anything is published, and unknown plans', async () => {
    await expect(quoteService.createQuote({ planId: 'pro', targetMarket: 'IN' }, auth)).rejects.toMatchObject({ code: 'PRICE_LIST_NOT_PUBLISHED' });
    await strategyService.saveStrategy(ORG, PROJECT, input, 0, USER);
    await strategyService.publishPriceList(ORG, PROJECT, 1, USER);
    await expect(quoteService.createQuote({ planId: 'nope', targetMarket: 'IN' }, auth)).rejects.toMatchObject({ code: 'PLAN_NOT_FOUND' });
  });

  it('prices amount-based quotes with the strategy and the locked rate', async () => {
    await strategyService.saveStrategy(ORG, PROJECT, input, 0, USER);
    await strategyService.publishPriceList(ORG, PROJECT, 1, USER);
    const quote = await quoteService.createQuote({ amount: 29, currency: 'USD', targetMarket: 'IN', pricingMode: 'localized' }, auth);
    expect(quote.pricingModelVersion).toBe('v2');
    expect(quote.localizedAmount).toBe('999.00');
    expect(quote.strategy).toMatchObject({ version: 1, rateLocked: true, planId: null });
    await expect(quoteService.verifyQuote(quote.quoteId, auth)).resolves.toMatchObject({ valid: true });
  });

  it('does not let a request override dashboard rules', async () => {
    await strategyService.saveStrategy(ORG, PROJECT, input, 0, USER);
    await expect(quoteService.createQuote({
      amount: 29, currency: 'USD', targetMarket: 'IN', pricingMode: 'localized', sellerConstraints: { maximumRegionalDiscountPercent: 95 },
    }, auth)).rejects.toMatchObject({ code: 'RULES_MANAGED_IN_DASHBOARD' });
  });
});
