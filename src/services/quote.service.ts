import { Prisma } from '@prisma/client';
import type { Quote } from '@prisma/client';
import type { Decimal } from 'decimal.js';
import { env } from '../config/env.js';
import {
  calculateQuoteExpiry,
  generatePublicQuoteId,
  resolveEffectiveQuoteStatus,
} from '../domain/quotes/quote-lifecycle.js';
import { PricingConstraintError } from '../domain/pricing/pricing.errors.js';
import { prisma } from '../lib/prisma.js';
import type { CreateQuoteInput } from '../schemas/quote.schema.js';
import { AppError } from '../utils/app-error.js';
import { calculateFxPrice, calculateLocalizedPrice } from './pricing-engine.service.js';
import type { AuthContext } from '../types/auth-context.js';
import { applyProjectPricingDefaults, type ResolvedLocalizedQuoteInput } from './project-pricing.service.js';
import { Decimal as EngineDecimal } from 'decimal.js';
import { PLAN_QUOTE_VERSION, STRATEGY_ENGINE_VERSION, priceAmount, type PricedAmount } from '../domain/pricing/strategy-engine.js';
import type { PlanQuoteInput } from '../schemas/strategy.schema.js';
import { fxProvider } from './fx/cached-fx.provider.js';
import { readPricingConfig, type PublishedPlanPrice, type PublishedPriceList } from './pricing-strategy.service.js';

const MAX_PUBLIC_ID_ATTEMPTS = 3;

const toJson = (value: unknown): Prisma.InputJsonValue =>
  JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;

const decimalString = (value: Decimal | null | undefined, places: number): string | null =>
  value == null ? null : value.toFixed(places);

const effectiveStatus = (quote: Quote, now: Date) =>
  resolveEffectiveQuoteStatus({ status: quote.status, expiresAt: quote.expiresAt }, now);

export type QuoteResponse = {
  quoteId: string;
  status: 'ACTIVE' | 'EXPIRED' | 'INVALIDATED';
  mode: 'TEST' | 'LIVE';
  pricingMode: 'localized' | 'fx';
  sourceAmount: string;
  sourceCurrency: string;
  localizedAmount: string;
  localizedCurrency: string;
  targetMarket: string;
  buyerCountry: string | null;
  productType: string | null;
  pricingModelVersion: string;
  fx: { rate: string | null; provider: string | null; asOf: string | null; convertedAmount: string | null };
  adjustments: {
    affordabilityFactor: string | null;
    categoryFactor: string | null;
    rawRecommendedAmount: string | null;
  };
  constraints: {
    effectiveFloor: string | null;
    effectiveCeiling: string | null;
    effectiveFloorConstraint: string | null;
    appliedConstraints: Prisma.JsonValue | null;
    constraintsSatisfied: boolean;
  };
  recommendation: { amount: string; currency: string; range: { min: string | null; max: string | null } };
  rounding: { strategy: string };
  // Present for quotes made with a v2 pricing strategy: which rules and prices made this quote.
  strategy?: QuoteStrategyRecord;
  createdAt: string;
  expiresAt: string;
};

export type QuoteStrategyRecord = {
  version: number;
  hash: string;
  planId: string | null;
  priceListHash: string | null;
  rateLocked: boolean;
  taxDisplay: 'inclusive' | 'exclusive';
  price: { amount: string; net: string; gst: string; gstPercent: string };
  discount: { target: string; actual: string; maximum: string };
  guarantees: string[];
};

const STRATEGY_GUARANTEES = [
  'not_above_straight_conversion',
  'not_below_seller_floor',
  'plan_order_kept',
  'checkout_equals_quote',
];

const strategyRecord = (quote: Quote): QuoteStrategyRecord | undefined => {
  if (!quote.pricingModelVersion.startsWith(STRATEGY_ENGINE_VERSION)) return undefined;
  const record = quote.sellerConstraints as Partial<QuoteStrategyRecord> | null;
  return record && typeof record.version === 'number' ? record as QuoteStrategyRecord : undefined;
};

export type VerifiedQuoteResponse = {
  valid: true;
  quoteId: string;
  status: 'ACTIVE';
  pricingMode: 'localized' | 'fx';
  checkout: { amount: string; currency: 'INR' };
  buyerCountry: string | null;
  paymentCountry: string | null;
  expiresAt: string;
};

export const toQuoteResponse = (quote: Quote, now: Date): QuoteResponse => ({
  quoteId: quote.publicId,
  status: effectiveStatus(quote, now),
  mode: quote.apiMode,
  pricingMode: quote.pricingMode === 'FX' ? 'fx' : 'localized',
  sourceAmount: quote.sourceAmount.toFixed(4),
  sourceCurrency: quote.sourceCurrency,
  localizedAmount: quote.localizedAmount.toFixed(2),
  localizedCurrency: quote.localizedCurrency,
  targetMarket: quote.targetMarket,
  buyerCountry: quote.buyerCountry ?? null,
  productType: quote.productType,
  pricingModelVersion: quote.pricingModelVersion,
  fx: {
    rate: decimalString(quote.fxRate, 10),
    provider: quote.fxProvider,
    asOf: quote.fxRateAsOf?.toISOString() ?? null,
    convertedAmount: decimalString(quote.fxEquivalentAmount, 2),
  },
  adjustments: {
    affordabilityFactor: decimalString(quote.affordabilityFactor, 6),
    categoryFactor: decimalString(quote.categoryFactor, 6),
    rawRecommendedAmount: decimalString(quote.rawRecommendedAmount, 2),
  },
  constraints: {
    effectiveFloor: decimalString(quote.effectiveFloor, 2),
    effectiveCeiling: decimalString(quote.effectiveCeiling, 2),
    effectiveFloorConstraint: quote.effectiveFloorConstraint,
    appliedConstraints: quote.appliedConstraints ?? null,
    constraintsSatisfied: quote.effectiveFloor === null || quote.effectiveCeiling === null
      ? true
      : quote.effectiveFloor.lte(quote.effectiveCeiling),
  },
  recommendation: {
    amount: quote.localizedAmount.toFixed(2),
    currency: quote.localizedCurrency,
    range: { min: decimalString(quote.rangeMin, 2), max: decimalString(quote.rangeMax, 2) },
  },
  rounding: { strategy: quote.roundingStrategy },
  ...(strategyRecord(quote) ? { strategy: strategyRecord(quote) } : {}),
  createdAt: quote.createdAt.toISOString(),
  expiresAt: quote.expiresAt.toISOString(),
});

const isPublicIdCollision = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError
  && error.code === 'P2002'
  && Array.isArray(error.meta?.target)
  && error.meta.target.includes('publicId');

const assertCheckoutIntegrity = (quote: Quote): void => {
  const hasValidBaseRecord =
    quote.localizedCurrency === 'INR'
    && quote.targetMarket === 'IN'
    && quote.localizedAmount.gt(0);

  const hasValidFxRecord = quote.pricingMode === 'FX'
    && quote.pricingModelVersion === 'fx-v1'
    && quote.fxRate !== null
    && quote.fxRate.gt(0)
    && quote.fxEquivalentAmount !== null
    && quote.fxEquivalentAmount.eq(quote.localizedAmount)
    && quote.affordabilityFactor === null
    && quote.categoryFactor === null
    && quote.rangeMin === null
    && quote.rangeMax === null
    && quote.roundingStrategy === 'currency_precision_half_up';

  const hasValidLocalizedRecord = quote.pricingMode === 'LOCALIZED'
    && ['v1', STRATEGY_ENGINE_VERSION, PLAN_QUOTE_VERSION].includes(quote.pricingModelVersion)
    && quote.productType !== null
    && quote.effectiveFloor !== null
    && quote.effectiveCeiling !== null
    && quote.rangeMin !== null
    && quote.rangeMax !== null
    && quote.localizedAmount.gte(quote.effectiveFloor)
    && quote.localizedAmount.lte(quote.effectiveCeiling)
    && quote.rangeMin.lte(quote.localizedAmount)
    && quote.rangeMax.gte(quote.localizedAmount);

  const hasValidPricingRecord = hasValidBaseRecord && (hasValidFxRecord || hasValidLocalizedRecord);

  if (!hasValidPricingRecord) {
    throw new AppError(
      422,
      'QUOTE_NOT_VALID_FOR_CHECKOUT',
      'The stored quote failed checkout integrity validation',
      { valid: false, reason: 'QUOTE_NOT_VALID_FOR_CHECKOUT', quoteId: quote.publicId },
    );
  }
};

type QuotePricingData = Omit<Prisma.QuoteUncheckedCreateInput, 'publicId' | 'status' | 'projectId' | 'apiMode' | 'createdAt' | 'expiresAt'>;

const strategyColumns = (priced: Pick<PricedAmount, 'sourceAmount' | 'sourceCurrency' | 'fxRate' | 'convertedAmount' | 'targetDiscountPercent' | 'price' | 'floorDisplay' | 'ceilingDisplay' | 'floorConstraint'> & {
  targetDisplay: EngineDecimal; constraints: { type: string; amount: string }[];
}, meta: { productType: string; version: string; provider: string; asOf: Date | null; record: QuoteStrategyRecord }): QuotePricingData => ({
  pricingMode: 'LOCALIZED',
  sourceAmount: priced.sourceAmount.toFixed(4),
  sourceCurrency: priced.sourceCurrency,
  localizedAmount: priced.price.toFixed(2),
  localizedCurrency: 'INR',
  targetMarket: 'IN',
  productType: meta.productType,
  pricingModelVersion: meta.version,
  fxRate: priced.fxRate.toFixed(10),
  fxProvider: meta.provider,
  fxRateAsOf: meta.asOf,
  fxEquivalentAmount: priced.convertedAmount.toFixed(2),
  affordabilityFactor: new EngineDecimal(1).minus(priced.targetDiscountPercent.div(100)).toFixed(6),
  categoryFactor: '1.000000',
  rawRecommendedAmount: priced.targetDisplay.toFixed(2),
  // Stored floor rounds down and ceiling rounds up, so the exact price always sits inside them.
  effectiveFloor: priced.floorDisplay.toDecimalPlaces(2, EngineDecimal.ROUND_FLOOR).toFixed(2),
  effectiveCeiling: priced.ceilingDisplay.toDecimalPlaces(2, EngineDecimal.ROUND_CEIL).toFixed(2),
  effectiveFloorConstraint: priced.floorConstraint,
  rangeMin: priced.price.toFixed(2),
  rangeMax: priced.price.toFixed(2),
  roundingStrategy: 'nearest_local_price_point',
  appliedConstraints: toJson(priced.constraints),
  sellerConstraints: toJson(meta.record),
});

// Amount-based quote for a project with a v2 strategy. Uses the published, locked
// rate for the currency when there is one, so prices match the published list.
const strategyQuoteData = async (input: ResolvedLocalizedQuoteInput): Promise<QuotePricingData> => {
  const strategy = input.strategy!;
  const list = input.priceList?.strategyVersion === strategy.version ? input.priceList : undefined;
  const locked = list?.rates[input.currency];
  const rate = locked
    ? { rate: new EngineDecimal(locked.rate), provider: locked.provider, asOf: locked.asOf ? new Date(locked.asOf) : null }
    : await fxProvider.getRate(input.currency, 'INR');
  const priced = priceAmount({
    sourceAmount: new EngineDecimal(input.amount.toString()),
    sourceCurrency: input.currency,
    discountPercent: new EngineDecimal(strategy.discountPercent.toString()),
    maximumDiscountPercent: strategy.maximumDiscountPercent === undefined ? undefined : new EngineDecimal(strategy.maximumDiscountPercent.toString()),
    taxDisplay: strategy.taxDisplay,
    fx: { [input.currency]: rate.rate },
  });
  const factor = strategy.taxDisplay === 'inclusive' ? new EngineDecimal('1.18') : new EngineDecimal(1);
  return strategyColumns({
    ...priced,
    targetDisplay: priced.targetNet.mul(factor),
    constraints: priced.constraints.map(({ type, amount }) => ({ type, amount: amount.mul(factor).toFixed(2) })),
  }, {
    productType: input.productType,
    version: STRATEGY_ENGINE_VERSION,
    provider: rate.provider,
    asOf: rate.asOf,
    record: {
      version: strategy.version,
      hash: strategy.hash,
      planId: null,
      priceListHash: list?.hash ?? null,
      rateLocked: Boolean(locked),
      taxDisplay: strategy.taxDisplay,
      price: { amount: priced.price.toFixed(2), net: priced.net.toFixed(2), gst: priced.gst.toFixed(2), gstPercent: '18' },
      discount: { target: priced.targetDiscountPercent.toString(), actual: priced.actualDiscountPercent.toFixed(2), maximum: priced.maximumDiscountPercent.toString() },
      guarantees: STRATEGY_GUARANTEES.filter((guarantee) => guarantee !== 'plan_order_kept'),
    },
  });
};

const planQuoteData = (list: PublishedPriceList, plan: PublishedPlanPrice): QuotePricingData => {
  const rate = list.rates[plan.source.currency as keyof PublishedPriceList['rates']];
  return strategyColumns({
    sourceAmount: new EngineDecimal(plan.source.amount),
    sourceCurrency: plan.source.currency as PricedAmount['sourceCurrency'],
    fxRate: new EngineDecimal(plan.fx.rate),
    convertedAmount: new EngineDecimal(plan.fx.convertedAmount),
    targetDiscountPercent: new EngineDecimal(plan.discount.target),
    price: new EngineDecimal(plan.price.amount),
    floorDisplay: new EngineDecimal(plan.floor),
    ceilingDisplay: new EngineDecimal(plan.ceiling),
    floorConstraint: plan.floorConstraint as PricedAmount['floorConstraint'],
    targetDisplay: new EngineDecimal(plan.price.amount),
    constraints: plan.constraints,
  }, {
    productType: list.productType,
    version: PLAN_QUOTE_VERSION,
    provider: rate?.provider ?? 'locked',
    asOf: rate?.asOf ? new Date(rate.asOf) : null,
    record: {
      version: list.strategyVersion,
      hash: list.strategyHash,
      planId: plan.planId,
      priceListHash: list.hash,
      rateLocked: true,
      taxDisplay: list.taxDisplay,
      price: { ...plan.price, gstPercent: list.gstPercent },
      discount: plan.discount,
      guarantees: STRATEGY_GUARANTEES,
    },
  });
};

// Quote for a plan from the published price list: the price is exactly what was published.
export const preparePlanQuote = async (
  input: PlanQuoteInput,
  auth: AuthContext,
  now: Date = new Date(),
): Promise<Omit<Prisma.QuoteUncheckedCreateInput, 'publicId'>> => {
  const project = await prisma.project.findFirst({
    where: { id: auth.projectId, organizationId: auth.organizationId, status: 'ACTIVE' },
    select: { pricingConfig: true },
  });
  if (!project) throw new AppError(403, 'PROJECT_INACTIVE', 'Project is not active');
  const list = readPricingConfig(project.pricingConfig).priceList;
  if (!list) throw new AppError(409, 'PRICE_LIST_NOT_PUBLISHED', 'Publish your India prices in the dashboard before quoting plans');
  const plan = list.plans.find((entry) => entry.planId === input.planId);
  if (!plan) throw new AppError(404, 'PLAN_NOT_FOUND', `No published plan with id "${input.planId}"`);
  return {
    status: 'ACTIVE',
    projectId: auth.projectId,
    apiMode: auth.apiMode,
    createdAt: now,
    expiresAt: calculateQuoteExpiry(now, env.QUOTE_TTL_MINUTES),
    ...planQuoteData(list, plan),
  };
};

export const isPlanQuoteInput = (input: CreateQuoteInput | PlanQuoteInput): input is PlanQuoteInput => 'planId' in input;

export const prepareQuote = async (
  input: CreateQuoteInput,
  auth: AuthContext,
  now: Date = new Date(),
): Promise<Omit<Prisma.QuoteUncheckedCreateInput, 'publicId'>> => {
  try {
    const effectiveInput = await applyProjectPricingDefaults(input, auth);
    const commonData = {
      status: 'ACTIVE' as const,
      projectId: auth.projectId,
      apiMode: auth.apiMode,
      createdAt: now,
      expiresAt: calculateQuoteExpiry(now, env.QUOTE_TTL_MINUTES),
    };
    let data: Omit<Prisma.QuoteUncheckedCreateInput, 'publicId'>;

    if (effectiveInput.pricingMode === 'fx') {
      const { sourceAmount, sourceFx, convertedAmount } = await calculateFxPrice(effectiveInput);
      if (convertedAmount.lte(0)) {
        throw new AppError(422, 'PRICE_BELOW_MINIMUM', 'The converted price is below the minimum INR precision of 0.01');
      }
      data = {
        ...commonData,
        pricingMode: 'FX',
        sourceAmount: sourceAmount.toFixed(4),
        sourceCurrency: effectiveInput.currency,
        localizedAmount: convertedAmount.toFixed(2),
        localizedCurrency: 'INR',
        targetMarket: effectiveInput.targetMarket,
        productType: effectiveInput.productType ?? null,
        pricingModelVersion: 'fx-v1',
        fxRate: sourceFx.rate.toFixed(10),
        fxProvider: sourceFx.provider,
        fxRateAsOf: sourceFx.asOf,
        fxEquivalentAmount: convertedAmount.toFixed(2),
        affordabilityFactor: null,
        categoryFactor: null,
        rawRecommendedAmount: null,
        effectiveFloor: null,
        effectiveCeiling: null,
        effectiveFloorConstraint: null,
        rangeMin: null,
        rangeMax: null,
        roundingStrategy: 'currency_precision_half_up',
      };
    } else if (effectiveInput.strategy) {
      data = { ...commonData, ...(await strategyQuoteData(effectiveInput)) };
    } else {
      const { pricing: result, sourceFx, constraints } = await calculateLocalizedPrice(effectiveInput);
      data = {
        ...commonData,
        pricingMode: 'LOCALIZED',
        sourceAmount: result.source.amount.toFixed(4),
        sourceCurrency: result.source.currency,
        localizedAmount: result.recommendation.amount.toFixed(2),
        localizedCurrency: result.recommendation.currency,
        targetMarket: result.target.market,
        productType: result.adjustments.category,
        pricingModelVersion: result.pricingModelVersion,
        fxRate: result.fx.rate.toFixed(10),
        fxProvider: sourceFx.provider,
        fxRateAsOf: sourceFx.asOf,
        fxEquivalentAmount: result.fx.convertedAmount.toFixed(2),
        affordabilityFactor: result.adjustments.affordabilityFactor.toFixed(6),
        categoryFactor: result.adjustments.categoryFactor.toFixed(6),
        rawRecommendedAmount: result.adjustments.rawRecommendedAmount.toFixed(2),
        effectiveFloor: result.constraints.effectiveFloor.toFixed(2),
        effectiveCeiling: result.constraints.effectiveCeiling.toFixed(2),
        effectiveFloorConstraint: result.constraints.effectiveFloorConstraint,
        rangeMin: result.recommendation.range.min.toFixed(2),
        rangeMax: result.recommendation.range.max.toFixed(2),
        roundingStrategy: result.rounding.strategy,
        appliedConstraints: toJson(result.constraints.appliedConstraints.map(({ type, amount }) => ({
          type,
          amount: amount.toFixed(2),
        }))),
        sellerConstraints: effectiveInput.sellerConstraints ? toJson(effectiveInput.sellerConstraints) : undefined,
        sellerCostFxRate: constraints.sellerCostFxRate?.toFixed(10),
      };
    }

    return data;
  } catch (error) {
    if (error instanceof PricingConstraintError) {
      throw new AppError(422, 'CONSTRAINT_CONFLICT', error.message);
    }
    throw error;
  }
};

export const persistQuote = async (data: Omit<Prisma.QuoteUncheckedCreateInput, 'publicId'>, db: Prisma.TransactionClient = prisma) =>
  db.quote.create({ data: { ...data, publicId: generatePublicQuoteId() } });

// India prices are for buyers in India. A buyer the seller places elsewhere gets no India quote,
// and a project can insist that every quote says where the buyer is.
export const checkBuyerCountry = (buyerCountry: string | undefined, targetMarket: string, requireBuyerCountry: boolean) => {
  if (buyerCountry === undefined) {
    if (requireBuyerCountry) throw new AppError(400, 'BUYER_COUNTRY_REQUIRED', 'This project requires buyerCountry on every quote');
    return null;
  }
  if (buyerCountry !== targetMarket) {
    throw new AppError(422, 'BUYER_OUTSIDE_MARKET', `This buyer is in ${buyerCountry}, not ${targetMarket}. Show your regular price.`, { buyerCountry, targetMarket });
  }
  return buyerCountry;
};

export const prepareAnyQuote = async (input: CreateQuoteInput | PlanQuoteInput, auth: AuthContext, now: Date = new Date()) => {
  const project = await prisma.project.findFirst({ where: { id: auth.projectId, organizationId: auth.organizationId }, select: { requireBuyerCountry: true } });
  const buyerCountry = checkBuyerCountry(input.buyerCountry, input.targetMarket, project?.requireBuyerCountry ?? false);
  const prepared = isPlanQuoteInput(input) ? await preparePlanQuote(input, auth, now) : await prepareQuote(input, auth, now);
  return { ...prepared, buyerCountry };
};

export const createQuote = async (input: CreateQuoteInput | PlanQuoteInput, auth: AuthContext, now = new Date()) =>
  toQuoteResponse(await persistQuote(await prepareAnyQuote(input, auth, now)), now);

export const getQuoteById = async (
  quoteId: string,
  auth: AuthContext,
  now: Date = new Date(),
): Promise<QuoteResponse> => {
  const quote = await prisma.quote.findFirst({
    where: { publicId: quoteId, projectId: auth.projectId, apiMode: auth.apiMode },
  });
  if (!quote) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Quote not found');
  return toQuoteResponse(quote, now);
};

export const verifyQuote = async (
  quoteId: string,
  auth: AuthContext,
  now: Date = new Date(),
  db: Prisma.TransactionClient = prisma,
  paymentCountry?: string,
): Promise<VerifiedQuoteResponse> => {
  const quote = await db.quote.findFirst({
    where: { publicId: quoteId, projectId: auth.projectId, apiMode: auth.apiMode },
  });
  if (!quote) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Quote not found');

  const status = effectiveStatus(quote, now);
  if (status === 'EXPIRED') {
    throw new AppError(410, 'QUOTE_EXPIRED', 'Quote has expired and cannot be used for checkout', {
      valid: false,
      reason: 'QUOTE_EXPIRED',
      quoteId,
      expiresAt: quote.expiresAt.toISOString(),
    });
  }
  if (status === 'INVALIDATED') {
    throw new AppError(409, 'QUOTE_INVALIDATED', 'Quote has been invalidated and cannot be used for checkout', {
      valid: false,
      reason: 'QUOTE_INVALIDATED',
      quoteId,
    });
  }

  assertCheckoutIntegrity(quote);
  // A payment method from outside the market means the India price should not be charged.
  if (paymentCountry !== undefined && paymentCountry !== quote.targetMarket) {
    throw new AppError(422, 'PAYMENT_COUNTRY_MISMATCH', `The payment method is from ${paymentCountry}, not ${quote.targetMarket}. Charge your regular price.`, {
      valid: false, reason: 'PAYMENT_COUNTRY_MISMATCH', quoteId, paymentCountry, targetMarket: quote.targetMarket,
    });
  }
  return {
    valid: true,
    quoteId,
    status: 'ACTIVE',
    pricingMode: quote.pricingMode === 'FX' ? 'fx' : 'localized',
    checkout: { amount: quote.localizedAmount.toFixed(2), currency: 'INR' },
    buyerCountry: quote.buyerCountry ?? null,
    paymentCountry: paymentCountry ?? null,
    expiresAt: quote.expiresAt.toISOString(),
  };
};
