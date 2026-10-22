import { describe, it, expect, vi, beforeEach } from 'vitest';

const db = vi.hoisted(() => ({
  organization: { findUniqueOrThrow: vi.fn() },
  feedback: { findMany: vi.fn() },
  user: { findMany: vi.fn() },
  project: { findMany: vi.fn() },
}));
vi.mock('../src/lib/prisma.js', () => ({ prisma: db }));
const prepareQuote = vi.hoisted(() => vi.fn());
vi.mock('../src/services/quote.service.js', async (importOriginal) => ({ ...await importOriginal<object>(), prepareQuote }));

import { previewQuote } from '../src/services/dashboard.service.js';
import { listPlatformFeedback } from '../src/services/platform-admin.service.js';

const now = new Date('2026-10-22T10:00:00Z');
const input = { amount: 49, currency: 'USD' as const, targetMarket: 'IN' as const, pricingMode: 'localized' as const, productType: 'saas' as const };
const prepared = {
  status: 'ACTIVE', projectId: 'project-1', apiMode: 'TEST', createdAt: now, expiresAt: new Date('2026-10-22T10:30:00Z'),
  pricingMode: 'LOCALIZED', sourceAmount: '49.0000', sourceCurrency: 'USD', localizedAmount: '1499.00', localizedCurrency: 'INR', targetMarket: 'IN',
  productType: 'saas', pricingModelVersion: 'v1', fxRate: '87.7500000000', fxProvider: 'frankfurter', fxRateAsOf: now, fxEquivalentAmount: '4299.75',
  affordabilityFactor: '0.350000', categoryFactor: '1.000000', rawRecommendedAmount: '1504.91', effectiveFloor: null, effectiveCeiling: null,
  effectiveFloorConstraint: null, appliedConstraints: null, rangeMin: '1399.00', rangeMax: '1599.00', roundingStrategy: 'nearest_local_price_point',
};

describe('dashboard playground preview', () => {
  beforeEach(() => { prepareQuote.mockResolvedValue(prepared); });

  it('requires an approved workspace and never prices for pending ones', async () => {
    db.organization.findUniqueOrThrow.mockResolvedValue({ accessStatus: 'PENDING' });
    await expect(previewQuote('org-1', 'project-1', input, now)).rejects.toMatchObject({ code: 'EARLY_ACCESS_REQUIRED' });
    expect(prepareQuote).not.toHaveBeenCalled();
  });

  it('runs the real engine as a TEST request for the chosen project and returns an unsaved preview', async () => {
    db.organization.findUniqueOrThrow.mockResolvedValue({ accessStatus: 'APPROVED' });
    const preview = await previewQuote('org-1', 'project-1', input, now);
    expect(prepareQuote).toHaveBeenCalledWith(input, expect.objectContaining({ organizationId: 'org-1', projectId: 'project-1', apiMode: 'TEST' }), now);
    expect(preview).toMatchObject({ preview: true, mode: 'TEST', pricingMode: 'localized', localizedAmount: '1499.00',
      fx: { rate: '87.7500000000', convertedAmount: '4299.75' }, recommendation: { amount: '1499.00', range: { min: '1399.00', max: '1599.00' } } });
    expect(preview).not.toHaveProperty('quoteId');
  });
});

describe('owner feedback inbox', () => {
  it('joins each entry with its workspace, author and project', async () => {
    db.feedback.findMany.mockResolvedValue([
      { id: 'f1', organizationId: 'org-1', userId: 'u1', rating: 'USEFUL', comment: 'Nice', projectId: 'p1', quoteId: null, createdAt: now, organization: { name: 'Acme' } },
      { id: 'f2', organizationId: 'org-2', userId: 'u2', rating: 'NOT_SURE', comment: null, projectId: null, quoteId: null, createdAt: now, organization: { name: 'Beta' } },
    ]);
    db.user.findMany.mockResolvedValue([{ id: 'u1', name: 'Riya', email: 'riya@acme.test' }]);
    db.project.findMany.mockResolvedValue([{ id: 'p1', name: 'Checkout' }]);
    const inbox = await listPlatformFeedback();
    expect(inbox[0]).toMatchObject({ id: 'f1', organizationName: 'Acme', author: { email: 'riya@acme.test' }, project: { name: 'Checkout' } });
    expect(inbox[1]).toMatchObject({ id: 'f2', organizationName: 'Beta', author: null, project: null });
    expect(inbox[0]).not.toHaveProperty('userId');
  });
});
