import { Decimal } from 'decimal.js';
import { calculateConstraintBounds } from './constraints.js';
import { clampDecimal } from './decimal.utils.js';
import { roundToInrPricePoint } from './inr-rounding.js';
import { PRICING_CONFIG, PRICING_MODEL_VERSION, ROUNDING_STRATEGY } from './pricing.config.js';
import type { PricingEngineInput, PricingEngineResult } from './pricing.types.js';

export const calculatePrice = (input: PricingEngineInput): PricingEngineResult => {
  const categoryFactor = PRICING_CONFIG.categoryFactors[input.productType];
  const fxEquivalentAmount = input.sourceAmount.mul(input.fxRate);
  const affordabilityAdjustedAmount = fxEquivalentAmount.mul(PRICING_CONFIG.indiaAffordabilityFactor);
  const rawRecommendedAmount = affordabilityAdjustedAmount.mul(categoryFactor);
  const bounds = calculateConstraintBounds(fxEquivalentAmount, input.constraints);
  const safeRawPrice = clampDecimal(rawRecommendedAmount, bounds.effectiveFloor, bounds.effectiveCeiling);
  const recommendedAmount = roundToInrPricePoint(
    safeRawPrice,
    bounds.effectiveFloor,
    bounds.effectiveCeiling,
  );

  const lowerRaw = clampDecimal(
    safeRawPrice.mul(PRICING_CONFIG.rangeLowerFactor),
    bounds.effectiveFloor,
    recommendedAmount,
  );
  const upperRaw = clampDecimal(
    safeRawPrice.mul(PRICING_CONFIG.rangeUpperFactor),
    recommendedAmount,
    bounds.effectiveCeiling,
  );
  const rangeMin = roundToInrPricePoint(lowerRaw, bounds.effectiveFloor, recommendedAmount);
  const rangeMax = roundToInrPricePoint(upperRaw, recommendedAmount, bounds.effectiveCeiling);

  return {
    pricingModelVersion: PRICING_MODEL_VERSION,
    source: { amount: input.sourceAmount, currency: input.sourceCurrency },
    target: { market: input.targetMarket, currency: 'INR' },
    fx: { rate: input.fxRate, convertedAmount: fxEquivalentAmount },
    adjustments: {
      affordabilityFactor: PRICING_CONFIG.indiaAffordabilityFactor,
      affordabilityAdjustedAmount,
      category: input.productType,
      categoryFactor,
      rawRecommendedAmount,
    },
    constraints: {
      effectiveFloor: bounds.effectiveFloor,
      effectiveCeiling: bounds.effectiveCeiling,
      appliedConstraints: bounds.appliedConstraints,
      effectiveFloorConstraint: bounds.effectiveFloorConstraint,
      constraintsSatisfied: true,
    },
    recommendation: {
      amount: recommendedAmount,
      currency: 'INR',
      range: { min: rangeMin, max: rangeMax },
    },
    rounding: { strategy: ROUNDING_STRATEGY },
  };
};
