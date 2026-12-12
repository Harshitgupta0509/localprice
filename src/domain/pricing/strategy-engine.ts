import { createHash } from 'node:crypto';
import { Decimal } from 'decimal.js';
import { decimalMax } from './decimal.utils.js';
import { roundToInrPricePoint } from './inr-rounding.js';
import { PricingConstraintError } from './pricing.errors.js';
import type { ProductType, SellerCostCurrency, SourceCurrency } from './pricing.types.js';

/*
  Pricing engine v2: the seller's strategy, applied to a whole plan ladder.

  The seller chooses how much cheaper India should be than a straight currency
  conversion. The engine applies that to every plan and guarantees:
    1. never above the straight conversion (excluding GST),
    2. never below the seller's floors (biggest discount, plan minimum, cost + margin),
    3. plan order is kept: a more expensive plan abroad is never cheaper in India,
    4. an annual plan keeps roughly the same saving as abroad and never costs
       more than twelve months of its monthly plan,
    5. prices land on familiar Indian price points (₹499, ₹999, ₹2,999),
    6. same strategy + same exchange rates => same prices (pure function).
  If the rules cannot all be met, it throws instead of returning a wrong price.
*/

export const STRATEGY_ENGINE_VERSION = 'v2' as const;
export const PLAN_QUOTE_VERSION = 'v2-plan' as const;
export const INDIA_GST_PERCENT = new Decimal(18);
const HUNDRED = new Decimal(100);
const GST_FACTOR = new Decimal(1).plus(INDIA_GST_PERCENT.div(HUNDRED));

// Suggested India discounts per category. Starting points the seller adjusts.
export const DISCOUNT_PRESETS: Readonly<Record<ProductType, number>> = Object.freeze({
  ai_tool: 60,
  creator_tool: 60,
  online_course: 65,
  saas: 55,
  developer_tool: 40,
  gaming: 65,
});

// Extra room below the target discount that rounding may use, unless the seller sets their own cap.
export const DEFAULT_DISCOUNT_HEADROOM = 10;
export const MAX_DISCOUNT_PERCENT = 90;

export type PlanInterval = 'month' | 'year' | 'one_time';
export type TaxDisplay = 'inclusive' | 'exclusive';

export type StrategyPlan = {
  id: string;
  name: string;
  amount: Decimal;
  currency: SourceCurrency;
  interval: PlanInterval;
  discountPercent?: Decimal;
  minimumPriceINR?: Decimal;
  cost?: { amount: Decimal; currency: SellerCostCurrency };
  annualOf?: string;
};

export type PricingStrategy = {
  productType: ProductType;
  discountPercent: Decimal;
  maximumDiscountPercent?: Decimal;
  minimumMarginPercent?: Decimal;
  taxDisplay: TaxDisplay;
  repricingThresholdPercent: Decimal;
  plans: StrategyPlan[];
};

export type FxTable = Partial<Record<SellerCostCurrency, Decimal>>;

export type StrategyConstraintType =
  | 'direct_fx_ceiling'
  | 'maximum_discount'
  | 'plan_minimum_price'
  | 'cost_and_margin';

export type PlanAdjustment = 'ladder_order' | 'annual_saving';

export type PricedAmount = {
  sourceAmount: Decimal;
  sourceCurrency: SourceCurrency;
  fxRate: Decimal;
  convertedAmount: Decimal;
  targetDiscountPercent: Decimal;
  maximumDiscountPercent: Decimal;
  taxDisplay: TaxDisplay;
  targetNet: Decimal;
  floorNet: Decimal;
  ceilingNet: Decimal;
  floorConstraint: StrategyConstraintType | null;
  constraints: { type: StrategyConstraintType; amount: Decimal }[];
  // What the buyer pays (GST included when taxDisplay is inclusive).
  price: Decimal;
  net: Decimal;
  gst: Decimal;
  floorDisplay: Decimal;
  ceilingDisplay: Decimal;
  actualDiscountPercent: Decimal;
  cleanPricePoint: boolean;
};

export type PricedPlan = PricedAmount & {
  planId: string;
  name: string;
  interval: PlanInterval;
  adjustments: PlanAdjustment[];
  annualSaving?: { sourcePercent: Decimal; indiaPercent: Decimal; monthlyPlanId: string };
};

const displayFactor = (taxDisplay: TaxDisplay) => (taxDisplay === 'inclusive' ? GST_FACTOR : new Decimal(1));
const money = (value: Decimal) => value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

const isCleanPricePoint = (value: Decimal) => {
  if (!value.isInteger()) return false;
  const lastTwo = value.mod(100).toNumber();
  return lastTwo === 99 || lastTwo === 49;
};

const fxFor = (fx: FxTable, currency: SellerCostCurrency): Decimal => {
  if (currency === 'INR') return new Decimal(1);
  const rate = fx[currency];
  if (!rate || rate.lte(0)) throw new PricingConstraintError(`No exchange rate available for ${currency}`);
  return rate;
};

export const effectiveMaximumDiscount = (target: Decimal, explicit?: Decimal) =>
  explicit ?? Decimal.min(target.plus(DEFAULT_DISCOUNT_HEADROOM), MAX_DISCOUNT_PERCENT);

type PriceInput = {
  sourceAmount: Decimal;
  sourceCurrency: SourceCurrency;
  discountPercent: Decimal;
  maximumDiscountPercent?: Decimal;
  minimumPriceINR?: Decimal;
  cost?: { amount: Decimal; currency: SellerCostCurrency };
  minimumMarginPercent?: Decimal;
  taxDisplay: TaxDisplay;
  fx: FxTable;
  label?: string;
};

// Prices one amount with the strategy rules. Used for single API quotes and for each plan.
export const priceAmount = (input: PriceInput): PricedAmount => {
  const fxRate = fxFor(input.fx, input.sourceCurrency);
  const convertedAmount = input.sourceAmount.mul(fxRate);
  const factor = displayFactor(input.taxDisplay);
  const maximumDiscountPercent = effectiveMaximumDiscount(input.discountPercent, input.maximumDiscountPercent);
  if (maximumDiscountPercent.lt(input.discountPercent)) {
    throw new PricingConstraintError('The biggest allowed discount is smaller than the target India discount');
  }

  const targetNet = convertedAmount.mul(new Decimal(1).minus(input.discountPercent.div(HUNDRED)));
  const constraints: PricedAmount['constraints'] = [
    { type: 'maximum_discount', amount: convertedAmount.mul(new Decimal(1).minus(maximumDiscountPercent.div(HUNDRED))) },
  ];
  // Plan minimums are what the buyer sees, so convert them back to a pre-GST amount.
  if (input.minimumPriceINR) constraints.push({ type: 'plan_minimum_price', amount: input.minimumPriceINR.div(factor) });
  if (input.cost) {
    const costINR = input.cost.amount.mul(fxFor(input.fx, input.cost.currency));
    const margin = (input.minimumMarginPercent ?? new Decimal(0)).div(HUNDRED);
    constraints.push({ type: 'cost_and_margin', amount: costINR.div(new Decimal(1).minus(margin)) });
  }
  const floorNet = decimalMax(constraints.map(({ amount }) => amount));
  const floorConstraint = constraints.find(({ amount }) => amount.eq(floorNet))?.type ?? null;
  const ceilingNet = convertedAmount;
  constraints.push({ type: 'direct_fx_ceiling', amount: ceilingNet });

  if (floorNet.gt(ceilingNet)) {
    throw new PricingConstraintError(
      `${input.label ? `${input.label}: ` : ''}your floor (₹${money(floorNet.mul(factor)).toFixed(2)}) is above the straight conversion (₹${money(ceilingNet.mul(factor)).toFixed(2)})`,
    );
  }

  const floorDisplay = floorNet.mul(factor);
  const ceilingDisplay = ceilingNet.mul(factor);
  const target = Decimal.max(floorDisplay, Decimal.min(targetNet.mul(factor), ceilingDisplay));
  const price = roundToInrPricePoint(target, floorDisplay, ceilingDisplay);
  return finish({
    sourceAmount: input.sourceAmount, sourceCurrency: input.sourceCurrency, fxRate, convertedAmount,
    targetDiscountPercent: input.discountPercent, maximumDiscountPercent, taxDisplay: input.taxDisplay,
    targetNet, floorNet, ceilingNet, floorConstraint, constraints, floorDisplay, ceilingDisplay,
  }, price);
};

const finish = (base: Omit<PricedAmount, 'price' | 'net' | 'gst' | 'actualDiscountPercent' | 'cleanPricePoint'>, price: Decimal): PricedAmount => {
  const factor = displayFactor(base.taxDisplay);
  const net = money(price.div(factor));
  const gst = money(price.minus(net));
  const actualDiscountPercent = base.convertedAmount.isZero()
    ? new Decimal(0)
    : new Decimal(1).minus(price.div(factor).div(base.convertedAmount)).mul(HUNDRED).toDecimalPlaces(2);
  return { ...base, price: money(price), net, gst, actualDiscountPercent, cleanPricePoint: isCleanPricePoint(price) };
};

// Re-prices a plan at a different target while keeping its own floor and ceiling.
const repriceWithin = (priced: PricedAmount, target: Decimal, floorDisplay = priced.floorDisplay): PricedAmount => {
  if (floorDisplay.gt(priced.ceilingDisplay)) {
    throw new PricingConstraintError('Plan prices cannot keep their order within the straight-conversion ceiling');
  }
  const clamped = Decimal.max(floorDisplay, Decimal.min(target, priced.ceilingDisplay));
  return finish(priced, roundToInrPricePoint(clamped, floorDisplay, priced.ceilingDisplay));
};

const assertPlanReferences = (plans: StrategyPlan[]) => {
  const ids = new Set<string>();
  for (const plan of plans) {
    if (ids.has(plan.id)) throw new PricingConstraintError(`Plan id "${plan.id}" is used twice`);
    ids.add(plan.id);
  }
  for (const plan of plans) {
    if (!plan.annualOf) continue;
    const monthly = plans.find((candidate) => candidate.id === plan.annualOf);
    if (plan.interval !== 'year') throw new PricingConstraintError(`Plan "${plan.id}" links to a monthly plan but is not yearly`);
    if (!monthly || monthly.interval !== 'month') {
      throw new PricingConstraintError(`Plan "${plan.id}" must link to a monthly plan`);
    }
  }
};

// A plan that costs more abroad never costs the same or less in India.
const keepLadderOrder = (priced: Map<string, PricedPlan>, interval: PlanInterval) => {
  const group = [...priced.values()]
    .filter((plan) => plan.interval === interval)
    .sort((left, right) => left.convertedAmount.cmp(right.convertedAmount) || left.planId.localeCompare(right.planId));
  for (let index = 1; index < group.length; index += 1) {
    const previous = priced.get(group[index - 1]!.planId)!;
    const current = priced.get(group[index]!.planId)!;
    if (current.convertedAmount.eq(previous.convertedAmount) || current.price.gt(previous.price)) continue;
    const floor = Decimal.max(current.floorDisplay, previous.price.plus(1));
    let next: PricedAmount;
    try {
      next = repriceWithin(current, floor, floor);
    } catch {
      throw new PricingConstraintError(
        `${current.name} would cost the same as or less than ${previous.name} in India. Lower the discount on ${current.name} or raise its price.`,
      );
    }
    priced.set(current.planId, { ...current, ...next, adjustments: [...current.adjustments, 'ladder_order'] });
  }
};

export const priceStrategy = (strategy: PricingStrategy, fx: FxTable): PricedPlan[] => {
  assertPlanReferences(strategy.plans);
  const priced = new Map<string, PricedPlan>();
  for (const plan of strategy.plans) {
    priced.set(plan.id, {
      ...priceAmount({
        sourceAmount: plan.amount,
        sourceCurrency: plan.currency,
        discountPercent: plan.discountPercent ?? strategy.discountPercent,
        maximumDiscountPercent: strategy.maximumDiscountPercent,
        minimumPriceINR: plan.minimumPriceINR,
        cost: plan.cost,
        minimumMarginPercent: strategy.minimumMarginPercent,
        taxDisplay: strategy.taxDisplay,
        fx,
        label: plan.name,
      }),
      planId: plan.id, name: plan.name, interval: plan.interval, adjustments: [],
    });
  }

  // Monthly and one-time ladders first, so annual plans can follow the final monthly prices.
  keepLadderOrder(priced, 'month');
  keepLadderOrder(priced, 'one_time');

  // Annual plans follow the India monthly price and keep the seller's own saving.
  for (const plan of strategy.plans) {
    if (!plan.annualOf) continue;
    const annual = priced.get(plan.id)!;
    const monthly = priced.get(plan.annualOf)!;
    const sourceSaving = new Decimal(1).minus(annual.convertedAmount.div(monthly.convertedAmount.mul(12)));
    const yearOfMonthly = monthly.price.mul(12);
    const target = yearOfMonthly.mul(new Decimal(1).minus(Decimal.max(sourceSaving, 0)));
    if (annual.floorDisplay.gt(yearOfMonthly)) {
      throw new PricingConstraintError(`${plan.name}: its floor is above twelve months of ${monthly.name}`);
    }
    // Never more than paying monthly for a year.
    const ceiling = Decimal.min(yearOfMonthly, annual.ceilingDisplay);
    const clamped = Decimal.max(annual.floorDisplay, Decimal.min(target, ceiling));
    const next = finish(annual, roundToInrPricePoint(clamped, annual.floorDisplay, ceiling));
    priced.set(plan.id, { ...annual, ...next, adjustments: next.price.eq(annual.price) ? [] : ['annual_saving'] });
  }

  keepLadderOrder(priced, 'year');

  for (const plan of strategy.plans) {
    if (!plan.annualOf) continue;
    const annual = priced.get(plan.id)!;
    const monthly = priced.get(plan.annualOf)!;
    const yearOfMonthly = monthly.price.mul(12);
    if (annual.price.gt(yearOfMonthly)) {
      throw new PricingConstraintError(`${annual.name} would cost more than twelve months of ${monthly.name}`);
    }
    priced.set(plan.id, { ...annual, annualSaving: {
      sourcePercent: new Decimal(1).minus(annual.convertedAmount.div(monthly.convertedAmount.mul(12))).mul(HUNDRED).toDecimalPlaces(1),
      indiaPercent: new Decimal(1).minus(annual.price.div(yearOfMonthly)).mul(HUNDRED).toDecimalPlaces(1),
      monthlyPlanId: monthly.planId,
    } });
  }

  return strategy.plans.map((plan) => priced.get(plan.id)!);
};

// Currencies whose rates a strategy needs (plan prices and plan costs).
export const strategyCurrencies = (strategy: Pick<PricingStrategy, 'plans'>): SellerCostCurrency[] => {
  const currencies = new Set<SellerCostCurrency>();
  for (const plan of strategy.plans) {
    currencies.add(plan.currency);
    if (plan.cost) currencies.add(plan.cost.currency);
  }
  currencies.delete('INR');
  return [...currencies].sort();
};

const canonical = (value: unknown): unknown => {
  if (value instanceof Decimal) return value.toString();
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => [key, canonical(entry)]));
  }
  return value;
};

export const fingerprint = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex').slice(0, 32);

// Largest exchange-rate move since the price list was locked, in percent.
export const rateDrift = (locked: FxTable, current: FxTable) => {
  const moves = Object.entries(locked).flatMap(([currency, rate]) => {
    const now = current[currency as SellerCostCurrency];
    if (!rate || !now) return [];
    return [{ currency: currency as SellerCostCurrency, lockedRate: rate, currentRate: now,
      changePercent: now.minus(rate).div(rate).mul(HUNDRED).toDecimalPlaces(2) }];
  });
  const largest = moves.reduce((max, move) => Decimal.max(max, move.changePercent.abs()), new Decimal(0));
  return { moves, largestChangePercent: largest };
};
