import { env } from './env.js';

export type PlanName = 'SANDBOX' | 'STARTER' | 'GROWTH' | 'BUSINESS' | 'ENTERPRISE';

export type PlanDefinition = {
  name: PlanName;
  displayName: string;
  monthlyPriceCents: number | null;
  includedRequests: number | null;
  allowsOverage: boolean;
  stripePriceId: string | null;
};

export const PLAN_DEFINITIONS: Record<PlanName, PlanDefinition> = {
  SANDBOX: { name: 'SANDBOX', displayName: 'Sandbox', monthlyPriceCents: 0, includedRequests: env.SANDBOX_REQUEST_LIMIT, allowsOverage: false, stripePriceId: null },
  STARTER: { name: 'STARTER', displayName: 'Starter', monthlyPriceCents: 1_900, includedRequests: 10_000, allowsOverage: true, stripePriceId: env.BILLING_PRICE_STARTER || null },
  GROWTH: { name: 'GROWTH', displayName: 'Growth', monthlyPriceCents: 4_900, includedRequests: 50_000, allowsOverage: true, stripePriceId: env.BILLING_PRICE_GROWTH || null },
  BUSINESS: { name: 'BUSINESS', displayName: 'Business', monthlyPriceCents: 14_900, includedRequests: 250_000, allowsOverage: true, stripePriceId: env.BILLING_PRICE_BUSINESS || null },
  ENTERPRISE: { name: 'ENTERPRISE', displayName: 'Enterprise', monthlyPriceCents: null, includedRequests: null, allowsOverage: true, stripePriceId: null },
};

export const OVERAGE_BLOCK_SIZE = 1_000;
export const OVERAGE_PRICE_CENTS = Math.round(env.OVERAGE_PRICE_PER_1000_REQUESTS * 100);
export const TEST_INCLUDED_REQUESTS = env.SANDBOX_REQUEST_LIMIT;
export const USAGE_THRESHOLDS = [50, 80, 100] as const;

export const includedRequestsFor = (plan: PlanName, customIncludedRequests?: number | null): number =>
  plan === 'ENTERPRISE' ? customIncludedRequests ?? 0 : PLAN_DEFINITIONS[plan].includedRequests ?? 0;

export const paidPlanRank = (plan: PlanName): number => ({ SANDBOX: 0, STARTER: 1, GROWTH: 2, BUSINESS: 3, ENTERPRISE: 4 })[plan];

export const calculateOverage = (consumedRequests: number, includedRequests: number) => {
  const overageRequests = Math.max(0, consumedRequests - includedRequests);
  const billableUnits = Math.ceil(overageRequests / OVERAGE_BLOCK_SIZE);
  return { overageRequests, billableUnits, estimatedCostCents: billableUnits * OVERAGE_PRICE_CENTS };
};
