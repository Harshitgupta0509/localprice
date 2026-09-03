import type { PlanName } from '../../config/plans.js';

export type ProviderSubscriptionState = {
  organizationId: string | null;
  customerId: string;
  subscriptionId: string;
  plan: PlanName | null;
  status: 'TRIALING' | 'ACTIVE' | 'PAST_DUE' | 'CANCELED' | 'INCOMPLETE';
  periodStart: Date;
  periodEnd: Date;
  cancelAtPeriodEnd: boolean;
};

export type BillingWebhookEvent = {
  id: string;
  type: string;
  subscription?: ProviderSubscriptionState;
  providerSubscriptionId?: string;
  providerCustomerId?: string;
  providerInvoiceId?: string;
  usagePeriodStart?: Date;
};

export interface BillingProviderClient {
  createCheckout(input: { organizationId: string; plan: PlanName; customerEmail: string; existingCustomerId?: string | null }): Promise<{ url: string }>;
  createPortal(customerId: string): Promise<{ url: string }>;
  changePlan(input: { subscriptionId: string; currentPlan: PlanName; newPlan: PlanName; timing: 'immediate' | 'period_end' }): Promise<void>;
  cancelAtPeriodEnd(subscriptionId: string): Promise<void>;
  addOverageCharge(input: { customerId: string; invoiceId: string; amountCents: number; description: string; idempotencyKey: string }): Promise<void>;
  verifyWebhook(payload: Buffer, signature: string): BillingWebhookEvent;
}
