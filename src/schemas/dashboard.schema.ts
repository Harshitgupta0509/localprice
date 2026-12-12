import { z } from 'zod';
import { SUPPORTED_PRODUCT_TYPES } from '../config/constants.js';
import { sellerConstraintsSchema } from './quote.schema.js';
import { MAX_ALLOWED_IPS, parseIpRule } from '../domain/auth/ip-allowlist.js';

const email = z.email().max(254).transform((value) => value.trim().toLowerCase());
const password = z.string().min(12).max(128);
const name = z.string().trim().min(2).max(160);

export const signupSchema = z.strictObject({
  name: z.string().trim().min(2).max(120),
  email,
  password,
  organizationName: name,
});

export const loginSchema = z.strictObject({ email, password });
export const organizationParamsSchema = z.object({ organizationId: z.uuid() });
export const projectParamsSchema = z.object({ organizationId: z.uuid(), projectId: z.uuid() });
export const apiKeyParamsSchema = z.object({ organizationId: z.uuid(), projectId: z.uuid(), apiKeyId: z.uuid() });
export const dashboardQuoteParamsSchema = z.object({ organizationId: z.uuid(), quoteId: z.string().regex(/^quote_[A-Za-z0-9_-]{24,32}$/) });

export const organizationUpdateSchema = z.strictObject({ name });
export const membershipCreateSchema = z.strictObject({ email, role: z.enum(['ADMIN', 'MEMBER']) });
export const membershipParamsSchema = z.object({ organizationId: z.uuid(), userId: z.uuid() });
export const membershipUpdateSchema = z.strictObject({ role: z.enum(['ADMIN', 'MEMBER']) });
export const projectCreateSchema = z.strictObject({ name });
export const projectUpdateSchema = z.strictObject({
  name: name.optional(),
  status: z.enum(['ACTIVE', 'ARCHIVED']).optional(),
}).refine((value) => Object.keys(value).length > 0, 'At least one field is required');

export const apiKeyCreateSchema = z.strictObject({ mode: z.enum(['TEST', 'LIVE']) });

export const pricingRulesSchema = z.strictObject({
  defaultProductType: z.enum(SUPPORTED_PRODUCT_TYPES).optional(),
  sellerConstraints: sellerConstraintsSchema.optional(),
  roundingStrategy: z.literal('nearest_local_price_point').optional(),
});

const optionalDate = z.iso.datetime().optional();
export const quoteHistoryQuerySchema = z.object({
  projectId: z.uuid().optional(),
  mode: z.enum(['TEST', 'LIVE']).optional(),
  status: z.enum(['ACTIVE', 'EXPIRED', 'INVALIDATED']).optional(),
  from: optionalDate,
  to: optionalDate,
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const usageQuerySchema = z.object({
  projectId: z.uuid().optional(),
  month: z.string().regex(/^\d{4}-\d{2}$/).optional(),
});
export const platformOrganizationQuerySchema = z.object({ status: z.enum(['PENDING', 'APPROVED', 'DISABLED', 'REVOKED']).optional() });
export const platformAccessSchema = z.strictObject({ status: z.enum(['APPROVED', 'DISABLED', 'REVOKED']) });
export const platformQuotaSchema = z.strictObject({ monthlyRequestLimit: z.number().int().min(0).max(10_000_000) });
export const platformProjectAccessSchema = z.strictObject({ status: z.enum(['ACTIVE', 'ARCHIVED']) });

// Phase 3: going LIVE, key restrictions and who gets India prices.
export const liveRequestSchema = z.strictObject({
  website: z.url({ protocol: /^https?$/ }).max(300),
  product: z.string().trim().min(10, 'Tell us a little more about what you sell').max(600),
  monthlyVolume: z.enum(['under_1k', '1k_10k', '10k_100k', 'over_100k']),
});
export const liveDecisionSchema = z.strictObject({
  decision: z.enum(['APPROVED', 'REJECTED', 'SUSPENDED']),
  note: z.string().trim().min(1).max(500).optional(),
}).refine((value) => value.decision === 'APPROVED' || value.note !== undefined, { path: ['note'], message: 'Say why, so the seller knows what to fix' });
export const apiKeyRestrictionsSchema = z.strictObject({
  label: z.string().trim().max(80).nullable().optional(),
  allowedIps: z.array(z.string().trim().refine((rule) => parseIpRule(rule) !== null, 'Use an IP address like 203.0.113.7 or a range like 203.0.113.0/24'))
    .max(MAX_ALLOWED_IPS).optional(),
}).refine((value) => Object.keys(value).length > 0, 'At least one field is required');
export const projectSecuritySchema = z.strictObject({ requireBuyerCountry: z.boolean() });

export type LiveRequestInput = z.infer<typeof liveRequestSchema>;
export type LiveDecisionInput = z.infer<typeof liveDecisionSchema>;
export type ApiKeyRestrictionsInput = z.infer<typeof apiKeyRestrictionsSchema>;

export type SignupInput = z.infer<typeof signupSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type PricingRulesInput = z.infer<typeof pricingRulesSchema>;
