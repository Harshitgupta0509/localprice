import type { Subscription } from '@prisma/client';
import { PLAN_DEFINITIONS, TEST_INCLUDED_REQUESTS, includedRequestsFor, type PlanName } from '../config/plans.js';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import type { AuthContext } from '../types/auth-context.js';
import { AppError } from '../utils/app-error.js';

export type BillingPolicy = {
  organizationId: string;
  subscriptionId: string | null;
  mode: 'TEST' | 'LIVE';
  plan: PlanName;
  periodStart: Date;
  periodEnd: Date;
  includedRequests: number;
  allowsOverage: boolean;
};

export const calendarMonthPeriod = (now: Date) => ({
  periodStart: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)),
  periodEnd: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)),
});

const assertLiveSubscriptionStatus = (subscription: Subscription, now: Date): void => {
  if (subscription.plan === 'SANDBOX') {
    throw new AppError(402, 'SUBSCRIPTION_REQUIRED', 'A paid subscription is required for LIVE requests');
  }
  if (subscription.status === 'ACTIVE' || subscription.status === 'TRIALING') return;
  if (subscription.status === 'PAST_DUE') {
    const graceEnd = new Date((subscription.pastDueSince ?? subscription.updatedAt).getTime() + env.BILLING_PAST_DUE_GRACE_DAYS * 86_400_000);
    if (now < graceEnd) return;
    throw new AppError(402, 'SUBSCRIPTION_PAST_DUE', 'Subscription payment is past due');
  }
  if (subscription.status === 'CANCELED' && subscription.cancelAtPeriodEnd && now < subscription.currentPeriodEnd) return;
  throw new AppError(402, 'SUBSCRIPTION_INACTIVE', 'An active subscription is required for LIVE requests');
};

export const resolveBillingPolicy = async (
  auth: AuthContext,
  now = new Date(),
  suppliedSubscription?: Subscription | null,
): Promise<BillingPolicy> => {
  if (auth.apiMode === 'TEST') {
    return {
      organizationId: auth.organizationId,
      subscriptionId: null,
      mode: 'TEST',
      plan: 'SANDBOX',
      ...calendarMonthPeriod(now),
      includedRequests: TEST_INCLUDED_REQUESTS,
      allowsOverage: false,
    };
  }

  const subscription = suppliedSubscription === undefined
    ? await prisma.subscription.findUnique({ where: { organizationId: auth.organizationId } })
    : suppliedSubscription;
  if (!subscription) {
    throw new AppError(402, 'SUBSCRIPTION_REQUIRED', 'A paid subscription is required for LIVE requests');
  }
  assertLiveSubscriptionStatus(subscription, now);
  const plan = subscription.plan as PlanName;
  return {
    organizationId: auth.organizationId,
    subscriptionId: subscription.id,
    mode: 'LIVE',
    plan,
    periodStart: subscription.currentPeriodStart,
    periodEnd: subscription.currentPeriodEnd,
    includedRequests: includedRequestsFor(plan, subscription.customIncludedRequests),
    allowsOverage: subscription.overageEnabled && PLAN_DEFINITIONS[plan].allowsOverage,
  };
};
