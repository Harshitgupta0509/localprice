import { Decimal } from 'decimal.js';
import { describe, expect, it } from 'vitest';
import { PricingConstraintError } from '../src/domain/pricing/pricing.errors.js';
import {
  priceAmount,
  priceStrategy,
  rateDrift,
  fingerprint,
  type PricingStrategy,
  type StrategyPlan,
} from '../src/domain/pricing/strategy-engine.js';

const D = (value: number | string) => new Decimal(value);
const fx = { USD: D('84.7'), EUR: D('91.8') };

const plan = (id: string, amount: number, interval: StrategyPlan['interval'] = 'month', extra: Partial<StrategyPlan> = {}): StrategyPlan => ({
  id, name: id, amount: D(amount), currency: 'USD', interval, ...extra,
});

const strategy = (plans: StrategyPlan[], extra: Partial<PricingStrategy> = {}): PricingStrategy => ({
  productType: 'saas', discountPercent: D(65), taxDisplay: 'exclusive', repricingThresholdPercent: D(5), plans, ...extra,
});

describe('strategy engine: single amounts', () => {
  it('applies the seller discount and lands on an Indian price point', () => {
    const result = priceAmount({ sourceAmount: D(29), sourceCurrency: 'USD', discountPercent: D(65), taxDisplay: 'exclusive', fx });
    expect(result.convertedAmount.toFixed(2)).toBe('2456.30');
    expect(result.price.toFixed(2)).toBe('899.00');
    expect(result.gst.toFixed(2)).toBe('0.00');
    expect(result.cleanPricePoint).toBe(true);
  });

  it('a smaller discount gives a higher India price', () => {
    const gentle = priceAmount({ sourceAmount: D(29), sourceCurrency: 'USD', discountPercent: D(20), taxDisplay: 'exclusive', fx });
    expect(gentle.price.toFixed(2)).toBe('1999.00');
    expect(gentle.price.lte(gentle.convertedAmount)).toBe(true);
  });

  it('includes 18% GST in the shown price and splits it out', () => {
    const result = priceAmount({ sourceAmount: D(29), sourceCurrency: 'USD', discountPercent: D(65), taxDisplay: 'inclusive', fx });
    expect(result.price.toFixed(2)).toBe('999.00');
    expect(result.net.toFixed(2)).toBe('846.61');
    expect(result.gst.toFixed(2)).toBe('152.39');
    // Pre-GST amount never exceeds the straight conversion.
    expect(result.net.lte(result.convertedAmount)).toBe(true);
  });

  it('never goes below cost plus the minimum margin', () => {
    const result = priceAmount({
      sourceAmount: D(29), sourceCurrency: 'USD', discountPercent: D(65), maximumDiscountPercent: D(80), taxDisplay: 'exclusive', fx,
      cost: { amount: D(8), currency: 'USD' }, minimumMarginPercent: D(30),
    });
    expect(result.floorConstraint).toBe('cost_and_margin');
    expect(result.price.gte(D(8).mul('84.7').div('0.7'))).toBe(true);
  });

  it('never discounts more than the biggest allowed discount', () => {
    const result = priceAmount({ sourceAmount: D(29), sourceCurrency: 'USD', discountPercent: D(65), maximumDiscountPercent: D(65), taxDisplay: 'exclusive', fx });
    expect(result.actualDiscountPercent.lte(65)).toBe(true);
  });

  it('refuses rules that cannot be met instead of returning a wrong price', () => {
    expect(() => priceAmount({
      sourceAmount: D(9), sourceCurrency: 'USD', discountPercent: D(65), taxDisplay: 'exclusive', fx, minimumPriceINR: D(5000),
    })).toThrow(PricingConstraintError);
    expect(() => priceAmount({
      sourceAmount: D(9), sourceCurrency: 'USD', discountPercent: D(65), maximumDiscountPercent: D(50), taxDisplay: 'exclusive', fx,
    })).toThrow(PricingConstraintError);
  });
});

describe('strategy engine: plan ladders', () => {
  it('prices a SaaS ladder and keeps it in order', () => {
    const prices = priceStrategy(strategy([plan('starter', 9), plan('pro', 29), plan('team', 99)]), fx);
    expect(prices.map((entry) => entry.price.toFixed(0))).toEqual(['249', '899', '2999']);
  });

  it('never lets a pricier plan abroad cost the same or less in India', () => {
    const prices = priceStrategy(strategy([plan('basic', 19, 'one_time'), plan('plus', 20, 'one_time')]), fx);
    const [basic, plus] = prices;
    expect(plus!.price.gt(basic!.price)).toBe(true);
    expect(plus!.adjustments).toContain('ladder_order');
  });

  it('keeps the annual saving and never charges more than twelve months', () => {
    const prices = priceStrategy(strategy([plan('pro', 29), plan('pro-annual', 290, 'year', { annualOf: 'pro' })]), fx);
    const [monthly, annual] = prices;
    expect(annual!.price.lte(monthly!.price.mul(12))).toBe(true);
    expect(annual!.annualSaving?.sourcePercent.toFixed(1)).toBe('16.7');
    expect(annual!.annualSaving!.indiaPercent.gt(5)).toBe(true);
  });

  it('per-plan discounts override the strategy discount', () => {
    const [team] = priceStrategy(strategy([plan('team', 99, 'month', { discountPercent: D(30) })]), fx);
    expect(team!.targetDiscountPercent.toFixed(0)).toBe('30');
    expect(team!.price.gt(D(99).mul('84.7').mul('0.6'))).toBe(true);
  });

  it('is deterministic for the same strategy and rates', () => {
    const rules = strategy([plan('starter', 9), plan('pro', 29)]);
    const first = priceStrategy(rules, fx).map((entry) => entry.price.toString());
    const second = priceStrategy(rules, fx).map((entry) => entry.price.toString());
    expect(second).toEqual(first);
    expect(fingerprint(rules)).toBe(fingerprint(strategy([plan('starter', 9), plan('pro', 29)])));
  });

  it('rejects broken plan links and duplicate ids', () => {
    expect(() => priceStrategy(strategy([plan('a', 9), plan('a', 19)]), fx)).toThrow(/used twice/);
    expect(() => priceStrategy(strategy([plan('pro-annual', 290, 'year', { annualOf: 'missing' })]), fx)).toThrow(/monthly plan/);
  });

  it('prices plans in other currencies with their own rate', () => {
    const [euro] = priceStrategy(strategy([{ ...plan('eu', 29), currency: 'EUR' }]), fx);
    expect(euro!.fxRate.toString()).toBe('91.8');
  });
});

describe('rate drift', () => {
  it('reports the largest move since the rates were locked', () => {
    const drift = rateDrift({ USD: D('84.7'), EUR: D('91.8') }, { USD: D('89.1'), EUR: D('91.0') });
    expect(drift.largestChangePercent.toFixed(2)).toBe('5.19');
  });
});
