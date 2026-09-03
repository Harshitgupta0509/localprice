import { Prisma, type SubscriptionPlan } from '@prisma/client';
import { OVERAGE_BLOCK_SIZE, OVERAGE_PRICE_CENTS, PLAN_DEFINITIONS, calculateOverage, paidPlanRank, type PlanName } from '../config/plans.js';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../utils/app-error.js';
import { recordAuditEvent } from './audit.service.js';
import { calendarMonthPeriod } from './billing-policy.service.js';
import { summarizeBillingUsage } from './billing-usage.service.js';
import type { BillingProviderClient, BillingWebhookEvent } from './billing/billing-provider.js';
import { getBillingProvider } from './billing/stripe.provider.js';

const paidPlans: PlanName[] = ['STARTER', 'GROWTH', 'BUSINESS'];
const assertPaidPlan = (plan: PlanName) => {
  if (!paidPlans.includes(plan)) throw new AppError(400, 'BILLING_PLAN_INVALID', 'Choose Starter, Growth, or Business');
};

const findSubscription = async (organizationId: string) => {
  const subscription = await prisma.subscription.findUnique({ where: { organizationId } });
  if (!subscription) throw new AppError(402, 'SUBSCRIPTION_REQUIRED', 'A subscription is required');
  return subscription;
};

export const getBillingSummary = async (organizationId: string, now = new Date()) => {
  const subscription = await findSubscription(organizationId);
  const testPeriod = calendarMonthPeriod(now);
  const [testUsage, liveUsage] = await Promise.all([
    prisma.billingUsagePeriod.findUnique({ where: { organizationId_mode_periodStart: { organizationId, mode: 'TEST', periodStart: testPeriod.periodStart } } }),
    prisma.billingUsagePeriod.findUnique({ where: { organizationId_mode_periodStart: { organizationId, mode: 'LIVE', periodStart: subscription.currentPeriodStart } } }),
  ]);
  const included = subscription.customIncludedRequests ?? PLAN_DEFINITIONS[subscription.plan].includedRequests ?? 0;
  const emptyUsage = (includedRequests: number) => summarizeBillingUsage({ consumedRequests: 0, includedRequests });
  return {
    subscription: {
      plan: subscription.plan,
      scheduledPlan: subscription.scheduledPlan,
      status: subscription.status,
      monthlyPriceCents: PLAN_DEFINITIONS[subscription.plan].monthlyPriceCents,
      currentPeriodStart: subscription.currentPeriodStart,
      currentPeriodEnd: subscription.currentPeriodEnd,
      cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
      canManageBilling: Boolean(subscription.providerCustomerId),
    },
    usage: {
      LIVE: liveUsage ? summarizeBillingUsage(liveUsage) : emptyUsage(included),
      TEST: testUsage ? summarizeBillingUsage(testUsage) : emptyUsage(PLAN_DEFINITIONS.SANDBOX.includedRequests ?? 0),
    },
    plans: paidPlans.map((plan) => ({ ...PLAN_DEFINITIONS[plan], stripePriceId: undefined })),
    overage: { blockSize: OVERAGE_BLOCK_SIZE, priceCentsPerBlock: OVERAGE_PRICE_CENTS, rounding: 'CEILING' },
  };
};

export const createSubscriptionCheckout = async (
  organizationId: string,
  customerEmail: string,
  plan: PlanName,
  provider: BillingProviderClient = getBillingProvider(),
) => {
  assertPaidPlan(plan);
  const subscription = await findSubscription(organizationId);
  if (subscription.providerSubscriptionId && ['ACTIVE', 'TRIALING', 'PAST_DUE'].includes(subscription.status)) {
    throw new AppError(409, 'SUBSCRIPTION_ALREADY_EXISTS', 'Manage the existing subscription instead of starting another checkout');
  }
  return provider.createCheckout({ organizationId, plan, customerEmail, existingCustomerId: subscription.providerCustomerId });
};

export const createBillingPortal = async (organizationId: string, provider: BillingProviderClient = getBillingProvider()) => {
  const subscription = await findSubscription(organizationId);
  if (!subscription.providerCustomerId) throw new AppError(409, 'BILLING_CUSTOMER_REQUIRED', 'Start a paid subscription first');
  return provider.createPortal(subscription.providerCustomerId);
};

export const changeSubscriptionPlan = async (
  organizationId: string,
  actorUserId: string,
  newPlan: PlanName,
  provider: BillingProviderClient = getBillingProvider(),
) => {
  assertPaidPlan(newPlan);
  const subscription = await findSubscription(organizationId);
  if (!subscription.providerSubscriptionId || !paidPlans.includes(subscription.plan)) {
    throw new AppError(409, 'SUBSCRIPTION_REQUIRED', 'Start a paid subscription before changing plans');
  }
  if (subscription.plan === newPlan) throw new AppError(409, 'BILLING_PLAN_UNCHANGED', 'Organization is already on this plan');
  const timing = paidPlanRank(newPlan) > paidPlanRank(subscription.plan) ? 'immediate' : 'period_end';
  await provider.changePlan({ subscriptionId: subscription.providerSubscriptionId, currentPlan: subscription.plan, newPlan, timing });
  await prisma.subscription.update({
    where: { id: subscription.id },
    data: timing === 'period_end' ? { scheduledPlan: newPlan } : { plan: newPlan, scheduledPlan: null, overageEnabled: true },
  });
  await recordAuditEvent({ actorUserId, organizationId, action: timing === 'immediate' ? 'billing.plan_upgraded' : 'billing.plan_downgrade_scheduled', resourceType: 'subscription', resourceId: subscription.id, metadata: { from: subscription.plan, to: newPlan } });
  return { plan: newPlan, effective: timing };
};

export const cancelSubscription = async (organizationId: string, actorUserId: string, provider: BillingProviderClient = getBillingProvider()) => {
  const subscription = await findSubscription(organizationId);
  if (!subscription.providerSubscriptionId) throw new AppError(409, 'SUBSCRIPTION_REQUIRED', 'No paid subscription exists');
  await provider.cancelAtPeriodEnd(subscription.providerSubscriptionId);
  const updated = await prisma.subscription.update({ where: { id: subscription.id }, data: { cancelAtPeriodEnd: true } });
  await recordAuditEvent({ actorUserId, organizationId, action: 'billing.cancel_scheduled', resourceType: 'subscription', resourceId: subscription.id });
  return updated;
};

const markProviderSubscription = async (event: BillingWebhookEvent) => {
  const incoming = event.subscription;
  if (!incoming) return;
  const existing = await prisma.subscription.findFirst({
    where: { OR: [
      { providerSubscriptionId: incoming.subscriptionId },
      ...(incoming.organizationId ? [{ organizationId: incoming.organizationId }] : []),
    ] },
  });
  if (!existing && !incoming.organizationId) throw new AppError(400, 'BILLING_WEBHOOK_INVALID', 'Subscription organization metadata is missing');
  const plan = (incoming.plan ?? existing?.plan ?? 'SANDBOX') as SubscriptionPlan;
  const data = {
    plan,
    scheduledPlan: null,
    status: incoming.status,
    billingProvider: 'STRIPE' as const,
    providerCustomerId: incoming.customerId,
    providerSubscriptionId: incoming.subscriptionId,
    currentPeriodStart: incoming.periodStart,
    currentPeriodEnd: incoming.periodEnd,
    cancelAtPeriodEnd: incoming.cancelAtPeriodEnd,
    overageEnabled: paidPlans.includes(plan),
    pastDueSince: incoming.status === 'PAST_DUE' ? existing?.pastDueSince ?? new Date() : null,
  };
  if (existing) await prisma.subscription.update({ where: { id: existing.id }, data });
  else await prisma.subscription.create({ data: { organizationId: incoming.organizationId!, ...data } });
};

export const processBillingWebhook = async (
  event: BillingWebhookEvent,
  provider: BillingProviderClient = getBillingProvider(),
): Promise<{ duplicate: boolean }> => {
  const prior = await prisma.processedBillingEvent.findUnique({ where: { providerEventId: event.id } });
  if (prior) return { duplicate: true };

  if (event.subscription) await markProviderSubscription(event);
  if (event.type === 'invoice.paid' && event.providerSubscriptionId) {
    await prisma.subscription.updateMany({ where: { providerSubscriptionId: event.providerSubscriptionId }, data: { status: 'ACTIVE', pastDueSince: null } });
  }
  if (event.type === 'invoice.payment_failed' && event.providerSubscriptionId) {
    await prisma.subscription.updateMany({ where: { providerSubscriptionId: event.providerSubscriptionId }, data: { status: 'PAST_DUE', pastDueSince: new Date() } });
  }
  if (event.type === 'invoice.created' && event.providerSubscriptionId && event.providerCustomerId && event.providerInvoiceId) {
    const subscription = await prisma.subscription.findUnique({ where: { providerSubscriptionId: event.providerSubscriptionId } });
    if (subscription) {
      const period = await prisma.billingUsagePeriod.findUnique({ where: { organizationId_mode_periodStart: { organizationId: subscription.organizationId, mode: 'LIVE', periodStart: event.usagePeriodStart ?? subscription.currentPeriodStart } } });
      if (period) {
        const overage = calculateOverage(period.consumedRequests, period.includedRequests);
        await provider.addOverageCharge({ customerId: event.providerCustomerId, invoiceId: event.providerInvoiceId, amountCents: overage.estimatedCostCents, description: `${overage.billableUnits} LocalPrice overage block(s)`, idempotencyKey: `overage:${event.id}` });
      }
    }
  }
  try {
    await prisma.processedBillingEvent.create({ data: { provider: 'STRIPE', providerEventId: event.id, eventType: event.type } });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return { duplicate: true };
    throw error;
  }
  return { duplicate: false };
};
