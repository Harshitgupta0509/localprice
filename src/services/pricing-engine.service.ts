import { Decimal } from 'decimal.js';
import { LOCALIZED_CURRENCY } from '../config/constants.js';
import { calculatePrice } from '../domain/pricing/pricing-engine.js';
import type { PricingConstraints } from '../domain/pricing/pricing.types.js';
import type { CreateQuoteInput } from '../schemas/quote.schema.js';
import { fxProvider } from './fx/cached-fx.provider.js';
import type { ResolvedFxQuoteInput, ResolvedLocalizedQuoteInput } from './project-pricing.service.js';

const toDecimal = (value: number | undefined): Decimal | undefined =>
  value === undefined ? undefined : new Decimal(value.toString());

const prepareConstraints = (input: CreateQuoteInput): PricingConstraints => {
  const constraints = input.sellerConstraints;
  if (!constraints) return {};

  return {
    maximumRegionalDiscountPercent: toDecimal(constraints.maximumRegionalDiscountPercent),
    minimumRevenueRetentionPercent: toDecimal(constraints.minimumRevenueRetentionPercent),
    minimumLocalizedPriceINR: toDecimal(constraints.minimumLocalizedPriceINR),
    maximumLocalizedPriceINR: toDecimal(constraints.maximumLocalizedPriceINR),
    sellerCostAmount: toDecimal(constraints.sellerCostAmount),
    sellerCostCurrency: constraints.sellerCostCurrency,
    minimumGrossMarginPercent: toDecimal(constraints.minimumGrossMarginPercent),
  };
};

export const calculateLocalizedPrice = async (input: ResolvedLocalizedQuoteInput) => {
  const sourceFx = await fxProvider.getRate(input.currency, LOCALIZED_CURRENCY);
  const constraints = prepareConstraints(input);

  if (constraints.sellerCostAmount !== undefined && constraints.sellerCostCurrency !== undefined) {
    const costFx = await fxProvider.getRate(constraints.sellerCostCurrency, LOCALIZED_CURRENCY);
    constraints.sellerCostFxRate = costFx.rate;
    constraints.sellerCostINR = constraints.sellerCostAmount.mul(costFx.rate);
  }

  const pricing = calculatePrice({
    sourceAmount: new Decimal(input.amount.toString()),
    sourceCurrency: input.currency,
    targetMarket: input.targetMarket,
    productType: input.productType,
    fxRate: sourceFx.rate,
    constraints,
  });

  return { pricing, sourceFx, constraints };
};

export const calculateFxPrice = async (input: ResolvedFxQuoteInput) => {
  const sourceAmount = new Decimal(input.amount.toString());
  const sourceFx = await fxProvider.getRate(input.currency, LOCALIZED_CURRENCY);
  const convertedAmount = sourceAmount
    .mul(sourceFx.rate)
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

  return { sourceAmount, sourceFx, convertedAmount };
};
