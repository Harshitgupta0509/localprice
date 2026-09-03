import type { RequestHandler } from 'express';
import * as billingService from '../services/billing.service.js';
import { getBillingProvider } from '../services/billing/stripe.provider.js';
import { AppError } from '../utils/app-error.js';

export const summary: RequestHandler = async (request, response) => {
  response.json({ data: await billingService.getBillingSummary(request.dashboardOrganization.organizationId) });
};
export const checkout: RequestHandler = async (request, response) => {
  response.status(201).json({ data: await billingService.createSubscriptionCheckout(request.dashboardOrganization.organizationId, request.dashboardAuth.email, request.body.plan) });
};
export const portal: RequestHandler = async (request, response) => {
  response.status(201).json({ data: await billingService.createBillingPortal(request.dashboardOrganization.organizationId) });
};
export const changePlan: RequestHandler = async (request, response) => {
  response.json({ data: await billingService.changeSubscriptionPlan(request.dashboardOrganization.organizationId, request.dashboardAuth.userId, request.body.plan) });
};
export const cancel: RequestHandler = async (request, response) => {
  response.json({ data: await billingService.cancelSubscription(request.dashboardOrganization.organizationId, request.dashboardAuth.userId) });
};
export const webhook: RequestHandler = async (request, response) => {
  const signature = request.header('stripe-signature');
  if (!signature) throw new AppError(400, 'BILLING_WEBHOOK_INVALID', 'Billing webhook signature is missing');
  const provider = getBillingProvider();
  const event = provider.verifyWebhook(request.body as Buffer, signature);
  const result = await billingService.processBillingWebhook(event, provider);
  response.json({ received: true, duplicate: result.duplicate });
};
