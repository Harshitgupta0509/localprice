import { Decimal } from 'decimal.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getRateMock, state, sent } = vi.hoisted(() => ({
  getRateMock: vi.fn(),
  state: { project: { id: '', organizationId: '', name: 'Writer Pro', status: 'ACTIVE', pricingConfig: null as unknown, updatedAt: new Date(0) } },
  sent: [] as { subject: string; text: string }[],
}));

vi.mock('../src/services/fx/cached-fx.provider.js', () => ({ fxProvider: { getRate: getRateMock } }));
vi.mock('../src/lib/mailer.js', () => ({ sendEmail: vi.fn(async (email: { subject: string; text: string }) => { sent.push(email); return true; }) }));
vi.mock('../src/lib/prisma.js', () => ({
  prisma: {
    project: {
      findMany: vi.fn(async () => [{ ...state.project }]),
      findUnique: vi.fn(async () => ({ ...state.project })),
      updateMany: vi.fn(async ({ where, data }: { where: { updatedAt: Date }; data: { pricingConfig: unknown } }) => {
        if (where.updatedAt.getTime() !== state.project.updatedAt.getTime()) return { count: 0 };
        state.project.pricingConfig = data.pricingConfig;
        state.project.updatedAt = new Date(state.project.updatedAt.getTime() + 1000);
        return { count: 1 };
      }),
    },
    auditEvent: { create: vi.fn(async ({ data }: { data: unknown }) => data) },
    organizationMembership: { findMany: vi.fn(async () => [{ user: { email: 'owner@seller.test' } }]) },
  },
}));

const strategy = await import('../src/services/pricing-strategy.service.js');
const { runRepricingCheck } = await import('../src/services/repricing-job.service.js');
const { strategyInputSchema } = await import('../src/schemas/strategy.schema.js');
const rates: Record<string, string> = { USD: '84.7' };
const ORG = '10000000-0000-4000-8000-0000000000bb';
const PROJECT = '20000000-0000-4000-8000-0000000000bb';

beforeEach(async () => {
  state.project = { id: PROJECT, organizationId: ORG, name: 'Writer Pro', status: 'ACTIVE', pricingConfig: {}, updatedAt: new Date(0) };
  sent.length = 0;
  rates.USD = '84.7';
  getRateMock.mockImplementation(async (currency: string) => ({ sourceCurrency: currency, targetCurrency: 'INR', rate: new Decimal(rates[currency]!), provider: 'frankfurter', asOf: new Date() }));
  const input = strategyInputSchema.parse({ productType: 'saas', discountPercent: 65, plans: [{ id: 'team', name: 'Team', amount: 99, currency: 'USD', interval: 'month' }] });
  await strategy.saveStrategy(ORG, PROJECT, input, 0, 'user');
  await strategy.publishPriceList(ORG, PROJECT, 1, 'user');
});

describe('daily re-pricing check', () => {
  it('stays quiet while rates are within the threshold', async () => {
    rates.USD = '86';
    expect(await runRepricingCheck()).toMatchObject({ checked: 1, notified: 0 });
    expect(sent).toHaveLength(0);
  });

  it('emails once when rates move past the threshold, listing price changes', async () => {
    rates.USD = '89.5';
    expect(await runRepricingCheck()).toMatchObject({ notified: 1 });
    expect(sent[0]?.subject).toContain('Exchange rates moved 5.67% for Writer Pro');
    expect(sent[0]?.text).toContain('Team: ₹3,499 → ₹3,699');
    expect(await runRepricingCheck()).toMatchObject({ checked: 0, notified: 0 });
    expect(sent).toHaveLength(1);
  });
});
