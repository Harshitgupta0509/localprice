import Stripe from 'stripe';
import { env } from '../../config/env.js';
import { PLAN_DEFINITIONS, type PlanName } from '../../config/plans.js';
import { AppError } from '../../utils/app-error.js';
import type { BillingProviderClient, BillingWebhookEvent, ProviderSubscriptionState } from './billing-provider.js';

const supportedPaidPlans: PlanName[] = ['STARTER', 'GROWTH', 'BUSINESS'];

const planForPrice = (priceId: string | null | undefined): PlanName | null =>
  supportedPaidPlans.find((plan) => PLAN_DEFINITIONS[plan].stripePriceId === priceId) ?? null;

const statusForStripe = (status: string): ProviderSubscriptionState['status'] => {
  if (status === 'active') return 'ACTIVE';
  if (status === 'trialing') return 'TRIALING';
  if (status === 'past_due' || status === 'unpaid') return 'PAST_DUE';
  if (status === 'canceled') return 'CANCELED';
  return 'INCOMPLETE';
};

type StripeSubscriptionShape = Stripe.Subscription & {
  current_period_start?: number;
  current_period_end?: number;
};

const subscriptionState = (raw: Stripe.Subscription): ProviderSubscriptionState => {
  const subscription = raw as StripeSubscriptionShape;
  const item = subscription.items.data[0];
  const periodStart = subscription.current_period_start ?? item?.current_period_start;
  const periodEnd = subscription.current_period_end ?? item?.current_period_end;
  if (!periodStart || !periodEnd) throw new AppError(400, 'BILLING_WEBHOOK_INVALID', 'Subscription billing period is missing');
  return {
    organizationId: subscription.metadata.organizationId || null,
    customerId: typeof subscription.customer === 'string' ? subscription.customer : subscription.customer.id,
    subscriptionId: subscription.id,
    plan: (subscription.metadata.plan as PlanName | undefined) ?? planForPrice(item?.price.id),
    status: statusForStripe(subscription.status),
    periodStart: new Date(periodStart * 1000),
    periodEnd: new Date(periodEnd * 1000),
    cancelAtPeriodEnd: subscription.cancel_at_period_end,
  };
};

const objectId = (value: unknown): string | undefined => {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object' && 'id' in value && typeof value.id === 'string') return value.id;
  return undefined;
};

export class StripeBillingProvider implements BillingProviderClient {
  private readonly stripe: Stripe;

  constructor(secretKey = env.BILLING_PROVIDER_SECRET_KEY, private readonly webhookSecret = env.BILLING_WEBHOOK_SECRET) {
    if (!secretKey) throw new AppError(503, 'BILLING_SERVICE_UNAVAILABLE', 'Billing is not configured');
    this.stripe = new Stripe(secretKey);
  }

  async createCheckout(input: { organizationId: string; plan: PlanName; customerEmail: string; existingCustomerId?: string | null }) {
    const price = PLAN_DEFINITIONS[input.plan].stripePriceId;
    if (!price) throw new AppError(503, 'BILLING_SERVICE_UNAVAILABLE', 'Billing plan is not configured');
    const session = await this.stripe.checkout.sessions.create({
      mode: 'subscription',
      line_items: [{ price, quantity: 1 }],
      success_url: `${env.BILLING_RETURN_URL}?billing=success`,
      cancel_url: `${env.BILLING_RETURN_URL}?billing=canceled`,
      client_reference_id: input.organizationId,
      ...(input.existingCustomerId ? { customer: input.existingCustomerId } : { customer_email: input.customerEmail }),
      subscription_data: { metadata: { organizationId: input.organizationId, plan: input.plan } },
      metadata: { organizationId: input.organizationId, plan: input.plan },
    });
    if (!session.url) throw new AppError(503, 'BILLING_SERVICE_UNAVAILABLE', 'Billing checkout could not be created');
    return { url: session.url };
  }

  async createPortal(customerId: string) {
    const session = await this.stripe.billingPortal.sessions.create({ customer: customerId, return_url: env.BILLING_RETURN_URL });
    return { url: session.url };
  }

  async changePlan(input: { subscriptionId: string; currentPlan: PlanName; newPlan: PlanName; timing: 'immediate' | 'period_end' }) {
    const subscription = await this.stripe.subscriptions.retrieve(input.subscriptionId);
    const item = subscription.items.data[0];
    const price = PLAN_DEFINITIONS[input.newPlan].stripePriceId;
    if (!item || !price) throw new AppError(503, 'BILLING_SERVICE_UNAVAILABLE', 'Billing plan is not configured');
    if (input.timing === 'immediate') {
      await this.stripe.subscriptions.update(input.subscriptionId, {
        items: [{ id: item.id, price }],
        proration_behavior: 'create_prorations',
        metadata: { ...subscription.metadata, plan: input.newPlan },
      });
      return;
    }
    const schedule = await this.stripe.subscriptionSchedules.create({ from_subscription: input.subscriptionId });
    const phase = schedule.phases[0];
    if (!phase) throw new AppError(503, 'BILLING_SERVICE_UNAVAILABLE', 'Billing schedule could not be created');
    await this.stripe.subscriptionSchedules.update(schedule.id, {
      end_behavior: 'release',
      phases: [
        { start_date: phase.start_date, end_date: phase.end_date, items: phase.items.map((entry) => ({ price: objectId(entry.price)!, quantity: entry.quantity ?? 1 })) },
        { start_date: phase.end_date, items: [{ price, quantity: 1 }], metadata: { organizationId: subscription.metadata.organizationId ?? '', plan: input.newPlan } },
      ],
    });
  }

  async cancelAtPeriodEnd(subscriptionId: string) {
    await this.stripe.subscriptions.update(subscriptionId, { cancel_at_period_end: true });
  }

  async addOverageCharge(input: { customerId: string; invoiceId: string; amountCents: number; description: string; idempotencyKey: string }) {
    if (input.amountCents <= 0) return;
    await this.stripe.invoiceItems.create({ customer: input.customerId, invoice: input.invoiceId, amount: input.amountCents, currency: 'usd', description: input.description }, { idempotencyKey: input.idempotencyKey });
  }

  verifyWebhook(payload: Buffer, signature: string): BillingWebhookEvent {
    if (!this.webhookSecret) throw new AppError(503, 'BILLING_SERVICE_UNAVAILABLE', 'Billing webhook is not configured');
    let event: Stripe.Event;
    try {
      event = this.stripe.webhooks.constructEvent(payload, signature, this.webhookSecret);
    } catch {
      throw new AppError(400, 'BILLING_WEBHOOK_INVALID', 'Billing webhook signature is invalid');
    }
    const result: BillingWebhookEvent = { id: event.id, type: event.type };
    if (event.type.startsWith('customer.subscription.')) {
      result.subscription = subscriptionState(event.data.object as Stripe.Subscription);
    } else if (event.type.startsWith('invoice.')) {
      const invoice = event.data.object as Stripe.Invoice;
      result.providerInvoiceId = invoice.id;
      result.usagePeriodStart = new Date(invoice.period_start * 1000);
      result.providerCustomerId = objectId(invoice.customer);
      const parent = invoice.parent as unknown as { subscription_details?: { subscription?: unknown } } | null;
      result.providerSubscriptionId = objectId(parent?.subscription_details?.subscription);
    }
    return result;
  }
}

let provider: BillingProviderClient | undefined;
export const getBillingProvider = (): BillingProviderClient => provider ??= new StripeBillingProvider();
export const setBillingProviderForTests = (value: BillingProviderClient | undefined) => { provider = value; };
