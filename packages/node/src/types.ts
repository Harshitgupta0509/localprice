export type SourceCurrency = 'USD' | 'EUR' | 'GBP' | 'CAD' | 'AUD' | 'SGD' | 'JPY' | 'KRW' | 'AED';
export type TargetMarket = 'IN';
export type LocalizedCurrency = 'INR';
export type ProductType = 'saas' | 'ai_tool' | 'developer_tool' | 'creator_tool' | 'online_course' | 'gaming';
export type ApiMode = 'TEST' | 'LIVE';
export type QuoteStatus = 'ACTIVE' | 'EXPIRED' | 'INVALIDATED';
export type PricingMode = 'localized' | 'fx';

export type SellerConstraints = {
  maximumRegionalDiscountPercent?: number;
  minimumRevenueRetentionPercent?: number;
  minimumLocalizedPriceINR?: number;
  maximumLocalizedPriceINR?: number;
  sellerCostAmount?: number;
  sellerCostCurrency?: SourceCurrency | 'INR';
  minimumGrossMarginPercent?: number;
};

type QuoteCreateBase = {
  amount: number;
  currency: SourceCurrency;
  targetMarket: TargetMarket;
};

export type QuoteCreateParams = QuoteCreateBase & ({
  pricingMode?: 'localized';
  productType?: ProductType;
  sellerConstraints?: SellerConstraints;
} | {
  pricingMode: 'fx';
  productType?: ProductType;
  sellerConstraints?: never;
});

export type RequestOptions = {
  requestId?: string;
  timeout?: number;
};

export type QuoteCreateOptions = RequestOptions & {
  idempotencyKey?: string;
};

export type Quote = {
  id: string;
  status: QuoteStatus;
  mode: ApiMode;
  pricingMode: PricingMode;
  source: { amount: string; currency: SourceCurrency };
  localized: { amount: string; currency: LocalizedCurrency };
  targetMarket: TargetMarket;
  productType: ProductType | null;
  pricingModelVersion: string;
  fx: { rate: string | null; provider: string | null; asOf: string | null; convertedAmount: string | null };
  adjustments: { affordabilityFactor: string | null; categoryFactor: string | null; rawRecommendedAmount: string | null };
  constraints: {
    effectiveFloor: string | null;
    effectiveCeiling: string | null;
    effectiveFloorConstraint: string | null;
    appliedConstraints: unknown;
    constraintsSatisfied: boolean;
  };
  recommendation: { amount: string; currency: LocalizedCurrency; range: { min: string | null; max: string | null } };
  rounding: { strategy: string };
  createdAt: string;
  expiresAt: string;
};

export type QuoteVerification = {
  valid: true;
  quoteId: string;
  status: 'ACTIVE';
  pricingMode: PricingMode;
  checkout: { amount: string; currency: LocalizedCurrency };
  expiresAt: string;
};

export type LocalPriceConfig = {
  apiKey: string;
  baseUrl?: string;
  timeout?: number;
  requestId?: string;
  maxRetries?: number;
};

export type ApiQuote = {
  quoteId: string;
  status: QuoteStatus;
  mode: ApiMode;
  pricingMode: PricingMode;
  sourceAmount: string;
  sourceCurrency: SourceCurrency;
  localizedAmount: string;
  localizedCurrency: LocalizedCurrency;
  targetMarket: TargetMarket;
  productType: ProductType | null;
  pricingModelVersion: string;
  fx: Quote['fx'];
  adjustments: Quote['adjustments'];
  constraints: Quote['constraints'];
  recommendation: Quote['recommendation'];
  rounding: Quote['rounding'];
  createdAt: string;
  expiresAt: string;
};
