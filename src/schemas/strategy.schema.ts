import { countryCodeSchema } from './quote.schema.js';
import { Decimal } from 'decimal.js';
import { z } from 'zod';
import {
  SUPPORTED_PRODUCT_TYPES,
  SUPPORTED_SELLER_COST_CURRENCIES,
  SUPPORTED_SOURCE_CURRENCIES,
} from '../config/constants.js';
import { MAX_DISCOUNT_PERCENT } from '../domain/pricing/strategy-engine.js';

const fourDecimals = (value: number) => new Decimal(value.toString()).decimalPlaces() <= 4;
const amount = z.number().finite().positive().max(999_999_999).refine(fourDecimals, 'At most four decimal places');
const discount = z.number().finite().min(0).max(MAX_DISCOUNT_PERCENT);

export const planIdSchema = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,47}$/, 'Use lowercase letters, numbers, - or _ (max 48)');

export const strategyPlanSchema = z.strictObject({
  id: planIdSchema,
  name: z.string().trim().min(1).max(80),
  amount,
  currency: z.enum(SUPPORTED_SOURCE_CURRENCIES),
  interval: z.enum(['month', 'year', 'one_time']),
  discountPercent: discount.optional(),
  minimumPriceINR: z.number().finite().positive().max(99_999_999).optional(),
  cost: z.strictObject({ amount, currency: z.enum(SUPPORTED_SELLER_COST_CURRENCIES) }).optional(),
  annualOf: planIdSchema.optional(),
});

export const strategyInputSchema = z.strictObject({
  productType: z.enum(SUPPORTED_PRODUCT_TYPES),
  discountPercent: discount,
  maximumDiscountPercent: discount.optional(),
  minimumMarginPercent: z.number().finite().min(0).max(95).optional(),
  taxDisplay: z.enum(['inclusive', 'exclusive']).default('inclusive'),
  repricingThresholdPercent: z.number().finite().min(1).max(50).default(5),
  plans: z.array(strategyPlanSchema).max(50).default([]),
}).superRefine((strategy, context) => {
  if (strategy.maximumDiscountPercent !== undefined && strategy.maximumDiscountPercent < strategy.discountPercent) {
    context.addIssue({ code: 'custom', path: ['maximumDiscountPercent'], message: 'The biggest allowed discount cannot be below the target discount' });
  }
  const ids = new Set<string>();
  strategy.plans.forEach((plan, index) => {
    if (ids.has(plan.id)) context.addIssue({ code: 'custom', path: ['plans', index, 'id'], message: 'Plan ids must be unique' });
    ids.add(plan.id);
    if (plan.discountPercent !== undefined && strategy.maximumDiscountPercent !== undefined && plan.discountPercent > strategy.maximumDiscountPercent) {
      context.addIssue({ code: 'custom', path: ['plans', index, 'discountPercent'], message: 'Above the biggest allowed discount' });
    }
    if (plan.annualOf !== undefined) {
      const monthly = strategy.plans.find((candidate) => candidate.id === plan.annualOf);
      if (plan.interval !== 'year' || !monthly || monthly.interval !== 'month') {
        context.addIssue({ code: 'custom', path: ['plans', index, 'annualOf'], message: 'A yearly plan can only link to a monthly plan' });
      }
    }
  });
});

export const saveStrategySchema = z.strictObject({
  strategy: strategyInputSchema,
  // The version the seller was editing; stops two people overwriting each other.
  baseVersion: z.number().int().min(0),
});

export const publishPriceListSchema = z.strictObject({ strategyVersion: z.number().int().min(1) });
export const rollbackStrategySchema = z.strictObject({ version: z.number().int().min(1), baseVersion: z.number().int().min(0) });

export const planQuoteSchema = z.strictObject({
  planId: planIdSchema,
  targetMarket: z.literal('IN'),
  buyerCountry: countryCodeSchema.optional(),
});

export type StrategyInput = z.infer<typeof strategyInputSchema>;
export type PlanQuoteInput = z.infer<typeof planQuoteSchema>;
