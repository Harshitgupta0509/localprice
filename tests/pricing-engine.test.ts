import { Decimal } from 'decimal.js';
import { describe, expect, it } from 'vitest';
import { calculatePrice } from '../src/domain/pricing/pricing-engine.js';
import { PricingConstraintError } from '../src/domain/pricing/pricing.errors.js';
import type {
  PricingConstraints,
  ProductType,
  SourceCurrency,
} from '../src/domain/pricing/pricing.types.js';
import { createQuoteSchema } from '../src/schemas/quote.schema.js';
import { roundToInrPricePoint } from '../src/domain/pricing/inr-rounding.js';

const price = (
  options: {
    amount?: string;
    currency?: SourceCurrency;
    rate?: string;
    productType?: ProductType;
    constraints?: PricingConstraints;
  } = {},
) => calculatePrice({
  sourceAmount: new Decimal(options.amount ?? '49'),
  sourceCurrency: options.currency ?? 'USD',
  targetMarket: 'IN',
  productType: options.productType ?? 'saas',
  fxRate: new Decimal(options.rate ?? '87.7551020408'),
  constraints: options.constraints,
});

describe('V1 pricing engine', () => {
  it('keeps fallback rounding within fractional seller bounds', () => {
    const result = roundToInrPricePoint(new Decimal('1.004'), new Decimal('1.004'), new Decimal('2'));
    expect(result.toFixed(2)).toBe('1.01');
  });

  it('rejects bounds with no representable positive INR price', () => {
    expect(() => roundToInrPricePoint(new Decimal('1.006'), new Decimal('1.005'), new Decimal('1.006')))
      .toThrow(PricingConstraintError);
  });
  it('calculates the USD SaaS acceptance scenario generically', () => {
    const result = price();
    expect(result.fx.convertedAmount.toDecimalPlaces(2).toFixed(2)).toBe('4300.00');
    expect(result.adjustments.rawRecommendedAmount.toDecimalPlaces(2).toFixed(2)).toBe('1505.00');
    expect(result.recommendation.amount.toFixed(2)).toBe('1499.00');
    expect(result.pricingModelVersion).toBe('v1');
  });

  it.each([
    ['EUR', '40', '100', '4000.00'],
    ['JPY', '10000', '0.58', '5800.00'],
    ['KRW', '100000', '0.062', '6200.00'],
    ['AED', '100', '23.6', '2360.00'],
  ] as const)('normalizes %s to INR using the supplied FX rate', (currency, amount, rate, converted) => {
    const result = price({ currency, amount, rate });
    expect(result.fx.convertedAmount.toFixed(2)).toBe(converted);
  });

  it.each([
    ['saas', '1.00', '350.00'],
    ['ai_tool', '1.00', '350.00'],
    ['developer_tool', '1.10', '385.00'],
    ['creator_tool', '0.95', '332.50'],
    ['online_course', '0.85', '297.50'],
    ['gaming', '0.80', '280.00'],
  ] as const)('applies the %s category factor', (productType, factor, rawAmount) => {
    const result = price({ amount: '10', rate: '100', productType });
    expect(result.adjustments.categoryFactor.toFixed(2)).toBe(factor);
    expect(result.adjustments.rawRecommendedAmount.toFixed(2)).toBe(rawAmount);
  });

  it('applies the configured India affordability adjustment', () => {
    const result = price({ amount: '10', rate: '100' });
    expect(result.adjustments.affordabilityFactor.toFixed(2)).toBe('0.35');
    expect(result.adjustments.affordabilityAdjustedAmount.toFixed(2)).toBe('350.00');
  });

  it('calculates the maximum-discount floor', () => {
    const result = price({ constraints: { maximumRegionalDiscountPercent: new Decimal(70) } });
    expect(result.constraints.effectiveFloor.toFixed(2)).toBe('1290.00');
    expect(result.constraints.effectiveFloorConstraint).toBe('maximum_regional_discount');
  });

  it('calculates the minimum revenue-retention floor', () => {
    const result = price({ constraints: { minimumRevenueRetentionPercent: new Decimal(40) } });
    expect(result.constraints.effectiveFloor.toFixed(2)).toBe('1720.00');
    expect(result.recommendation.amount.gte(result.constraints.effectiveFloor)).toBe(true);
  });

  it('honors an explicit seller floor', () => {
    const result = price({ constraints: { minimumLocalizedPriceINR: new Decimal(1600) } });
    expect(result.constraints.effectiveFloor.toFixed(2)).toBe('1600.00');
    expect(result.recommendation.amount.gte(1600)).toBe(true);
  });

  it('honors a seller ceiling', () => {
    const result = price({ constraints: { maximumLocalizedPriceINR: new Decimal(1400) } });
    expect(result.constraints.effectiveCeiling.toFixed(2)).toBe('1400.00');
    expect(result.recommendation.amount.lte(1400)).toBe(true);
  });

  it('selects the strongest of multiple floors', () => {
    const result = price({
      constraints: {
        maximumRegionalDiscountPercent: new Decimal(70),
        minimumRevenueRetentionPercent: new Decimal(35),
        minimumLocalizedPriceINR: new Decimal(1600),
      },
    });
    expect(result.constraints.effectiveFloor.toFixed(2)).toBe('1600.00');
    expect(result.constraints.effectiveFloorConstraint).toBe('minimum_localized_price');
  });

  it('calculates gross-margin protection from seller cost in INR', () => {
    const result = price({
      constraints: {
        sellerCostINR: new Decimal(600),
        minimumGrossMarginPercent: new Decimal(40),
      },
    });
    const marginFloor = result.constraints.appliedConstraints.find(({ type }) => type === 'minimum_gross_margin');
    expect(marginFloor?.amount.toFixed(2)).toBe('1000.00');
  });

  it('rejects a floor above the effective ceiling', () => {
    expect(() => price({ constraints: { minimumLocalizedPriceINR: new Decimal(5000) } }))
      .toThrow(PricingConstraintError);
  });

  it('rounds to an Indian-friendly price point', () => {
    expect(price().recommendation.amount.toFixed(2)).toBe('1499.00');
  });

  it('never rounds below the effective floor', () => {
    const result = price({ constraints: { minimumLocalizedPriceINR: new Decimal(1500) } });
    expect(result.recommendation.amount.gte(1500)).toBe(true);
  });

  it('never rounds above the effective ceiling', () => {
    const result = price({ constraints: { maximumLocalizedPriceINR: new Decimal(1450) } });
    expect(result.recommendation.amount.lte(1450)).toBe(true);
  });

  it('returns a bounded recommendation range containing the recommendation', () => {
    const result = price();
    expect(result.recommendation.range.min.lte(result.recommendation.amount)).toBe(true);
    expect(result.recommendation.range.max.gte(result.recommendation.amount)).toBe(true);
    expect(result.recommendation.range.min.gte(result.constraints.effectiveFloor)).toBe(true);
    expect(result.recommendation.range.max.lte(result.constraints.effectiveCeiling)).toBe(true);
  });

  it.each([
    { maximumRegionalDiscountPercent: -1 },
    { minimumRevenueRetentionPercent: 101 },
    { minimumLocalizedPriceINR: 2000, maximumLocalizedPriceINR: 1000 },
    { sellerCostAmount: 600, sellerCostCurrency: 'INR' },
    { sellerCostAmount: 600, sellerCostCurrency: 'INR', minimumGrossMarginPercent: 99 },
  ])('rejects invalid constraint input %#', (sellerConstraints) => {
    const parsed = createQuoteSchema.safeParse({
      amount: 49,
      currency: 'USD',
      targetMarket: 'IN',
      productType: 'saas',
      sellerConstraints,
    });
    expect(parsed.success).toBe(false);
  });

  it('is deterministic for identical input and FX rate', () => {
    const first = price();
    const second = price();
    expect(first.recommendation.amount.eq(second.recommendation.amount)).toBe(true);
    expect(first.recommendation.range.min.eq(second.recommendation.range.min)).toBe(true);
    expect(first.recommendation.range.max.eq(second.recommendation.range.max)).toBe(true);
  });
});
