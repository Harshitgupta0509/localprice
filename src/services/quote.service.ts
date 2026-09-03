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
import { applyProjectPricingDefaults } from './project-pricing.service.js';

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
  createdAt: string;
  expiresAt: string;
};

export type VerifiedQuoteResponse = {
  valid: true;
  quoteId: string;
  status: 'ACTIVE';
  pricingMode: 'localized' | 'fx';
  checkout: { amount: string; currency: 'INR' };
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
    && quote.pricingModelVersion === 'v1'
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

export const createQuote = async (input: CreateQuoteInput, auth: AuthContext, now = new Date()) =>
  toQuoteResponse(await persistQuote(await prepareQuote(input, auth, now)), now);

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
  return {
    valid: true,
    quoteId,
    status: 'ACTIVE',
    pricingMode: quote.pricingMode === 'FX' ? 'fx' : 'localized',
    checkout: { amount: quote.localizedAmount.toFixed(2), currency: 'INR' },
    expiresAt: quote.expiresAt.toISOString(),
  };
};
