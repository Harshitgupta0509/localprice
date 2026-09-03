import { describe, expect, it } from 'vitest';
import { pricingRulesSchema } from '../src/schemas/dashboard.schema.js';

describe('dashboard pricing-rule validation', () => {
  it('accepts valid project pricing defaults', () => {
    expect(pricingRulesSchema.safeParse({
      defaultProductType: 'saas',
      sellerConstraints: {
        maximumRegionalDiscountPercent: 70,
        minimumRevenueRetentionPercent: 30,
        minimumLocalizedPriceINR: 999,
        maximumLocalizedPriceINR: 2999,
      },
      roundingStrategy: 'nearest_local_price_point',
    }).success).toBe(true);
  });

  it('rejects a minimum price above the maximum price', () => {
    expect(pricingRulesSchema.safeParse({ sellerConstraints: {
      minimumLocalizedPriceINR: 3000,
      maximumLocalizedPriceINR: 1000,
    } }).success).toBe(false);
  });

  it('rejects invalid percentages and unsupported product types', () => {
    expect(pricingRulesSchema.safeParse({ sellerConstraints: { maximumRegionalDiscountPercent: 101 } }).success).toBe(false);
    expect(pricingRulesSchema.safeParse({ defaultProductType: 'ebook' }).success).toBe(false);
  });
});
