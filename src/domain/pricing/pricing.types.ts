import type { Decimal } from 'decimal.js';
import type {
  SUPPORTED_PRODUCT_TYPES,
  SUPPORTED_SELLER_COST_CURRENCIES,
  SUPPORTED_SOURCE_CURRENCIES,
} from '../../config/constants.js';

export type SourceCurrency = (typeof SUPPORTED_SOURCE_CURRENCIES)[number];
export type SellerCostCurrency = (typeof SUPPORTED_SELLER_COST_CURRENCIES)[number];
export type ProductType = (typeof SUPPORTED_PRODUCT_TYPES)[number];

export type PricingConstraints = {
  maximumRegionalDiscountPercent?: Decimal;
  minimumRevenueRetentionPercent?: Decimal;
  minimumLocalizedPriceINR?: Decimal;
  maximumLocalizedPriceINR?: Decimal;
  sellerCostAmount?: Decimal;
  sellerCostCurrency?: SellerCostCurrency;
  minimumGrossMarginPercent?: Decimal;
  sellerCostINR?: Decimal;
  sellerCostFxRate?: Decimal;
};

export type AppliedConstraintType =
  | 'maximum_regional_discount'
  | 'minimum_revenue_retention'
  | 'minimum_localized_price'
  | 'minimum_gross_margin'
  | 'maximum_localized_price'
  | 'direct_fx_ceiling';

export type AppliedConstraint = {
  type: AppliedConstraintType;
  amount: Decimal;
};

export type PricingEngineInput = {
  sourceAmount: Decimal;
  sourceCurrency: SourceCurrency;
  targetMarket: 'IN';
  productType: ProductType;
  fxRate: Decimal;
  constraints?: PricingConstraints;
};

export type PricingEngineResult = {
  pricingModelVersion: 'v1';
  source: { amount: Decimal; currency: SourceCurrency };
  target: { market: 'IN'; currency: 'INR' };
  fx: { rate: Decimal; convertedAmount: Decimal };
  adjustments: {
    affordabilityFactor: Decimal;
    affordabilityAdjustedAmount: Decimal;
    category: ProductType;
    categoryFactor: Decimal;
    rawRecommendedAmount: Decimal;
  };
  constraints: {
    effectiveFloor: Decimal;
    effectiveCeiling: Decimal;
    appliedConstraints: AppliedConstraint[];
    effectiveFloorConstraint: AppliedConstraintType | null;
    constraintsSatisfied: true;
  };
  recommendation: {
    amount: Decimal;
    currency: 'INR';
    range: { min: Decimal; max: Decimal };
  };
  rounding: { strategy: 'nearest_local_price_point' };
};
