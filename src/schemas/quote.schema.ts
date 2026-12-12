import { z } from 'zod';
import { Decimal } from 'decimal.js';
import {
  SUPPORTED_PRODUCT_TYPES,
  SUPPORTED_PRICING_MODES,
  SUPPORTED_SELLER_COST_CURRENCIES,
  SUPPORTED_SOURCE_CURRENCIES,
  SUPPORTED_TARGET_MARKETS,
} from '../config/constants.js';

const percentageSchema = z.number().finite().min(0).max(100);

export const sellerConstraintsSchema = z.strictObject({
  maximumRegionalDiscountPercent: percentageSchema.optional(),
  minimumRevenueRetentionPercent: percentageSchema.optional(),
  minimumLocalizedPriceINR: z.number().finite().positive().optional(),
  maximumLocalizedPriceINR: z.number().finite().positive().optional(),
  sellerCostAmount: z.number().finite().positive().optional(),
  sellerCostCurrency: z.enum(SUPPORTED_SELLER_COST_CURRENCIES).optional(),
  minimumGrossMarginPercent: z.number().finite().min(0).max(95).optional(),
}).superRefine((constraints, context) => {
  if (
    constraints.minimumLocalizedPriceINR !== undefined
    && constraints.maximumLocalizedPriceINR !== undefined
    && constraints.minimumLocalizedPriceINR > constraints.maximumLocalizedPriceINR
  ) {
    context.addIssue({
      code: 'custom',
      path: ['minimumLocalizedPriceINR'],
      message: 'minimumLocalizedPriceINR cannot exceed maximumLocalizedPriceINR',
    });
  }

  const costFields = [
    constraints.sellerCostAmount,
    constraints.sellerCostCurrency,
    constraints.minimumGrossMarginPercent,
  ];
  const suppliedCostFields = costFields.filter((value) => value !== undefined).length;
  if (suppliedCostFields > 0 && suppliedCostFields < costFields.length) {
    context.addIssue({
      code: 'custom',
      path: ['sellerCostAmount'],
      message: 'sellerCostAmount, sellerCostCurrency, and minimumGrossMarginPercent must be supplied together',
    });
  }
});

// ISO 3166-1 alpha-2, e.g. IN. Where the seller believes the buyer is (IP or billing address).
export const countryCodeSchema = z.string().regex(/^[A-Za-z]{2}$/, 'Use a two-letter country code such as IN').transform((value) => value.toUpperCase());

export const createQuoteSchema = z.strictObject({
  amount: z.number().finite().positive().max(999_999_999_999)
    .refine((value) => new Decimal(value.toString()).decimalPlaces() <= 4, 'amount supports at most four decimal places'),
  currency: z.enum(SUPPORTED_SOURCE_CURRENCIES),
  targetMarket: z.enum(SUPPORTED_TARGET_MARKETS),
  pricingMode: z.enum(SUPPORTED_PRICING_MODES).default('localized'),
  productType: z.enum(SUPPORTED_PRODUCT_TYPES).optional(),
  sellerConstraints: sellerConstraintsSchema.optional(),
  buyerCountry: countryCodeSchema.optional(),
});

// Optional at checkout: the country of the payment method (card issuer, UPI = IN).
// Other body fields are ignored: nothing a client sends can change the amount.
export const verifyQuoteSchema = z.object({ paymentCountry: countryCodeSchema.optional() });
export type VerifyQuoteInput = z.infer<typeof verifyQuoteSchema>;

export const quoteIdParamsSchema = z.object({
  quoteId: z.string().regex(
    /^quote_[A-Za-z0-9_-]{24,32}$/,
    'quoteId must be a valid LocalPrice public quote ID',
  ),
});

export type CreateQuoteInput = z.infer<typeof createQuoteSchema>;
export type CreateQuoteRequest = z.input<typeof createQuoteSchema>;

export const idempotencyKeySchema = z.string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9._:-]+$/, 'Idempotency-Key contains unsupported characters');
