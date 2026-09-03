# Archived: plans, usage, and billing (inactive)

LocalPrice subscriptions are billed per organization. Initial monthly prices and included LIVE requests are:

| Plan | Monthly price | Included LIVE requests |
|---|---:|---:|
| Sandbox | $0 | 1,000 TEST requests |
| Starter | $19 | 10,000 |
| Growth | $49 | 50,000 |
| Business | $149 | 250,000 |
| Enterprise | Manual | Custom |

Prices are initial V1 configuration and may change. The application reads plan definitions from one central configuration module.

## What is billable

A request is counted only when it successfully:

- creates a quote with `POST /v1/prices/quote`; or
- verifies a quote with `POST /v1/prices/quotes/{quoteId}/verify`.

Failed operations release their usage reservation. Quote retrieval, health, readiness, docs, dashboard traffic, authentication, and management operations do not consume billing quota. An idempotent replay does not execute or bill the operation twice.

## TEST and LIVE

TEST keys use a separate 1,000-request calendar-month sandbox quota. TEST usage never consumes the paid LIVE allowance and never creates paid overage. At the limit, TEST requests return HTTP `402` with `PLAN_LIMIT_REACHED`.

LIVE keys use the provider subscription period, including non-calendar renewal dates. Starter, Growth, and Business continue serving traffic beyond included usage while overage is enabled. Each organization, mode, and billing period is isolated.

An organization with no subscription or only the Sandbox plan receives `402 SUBSCRIPTION_REQUIRED` for LIVE billable requests. Sandbox allowance is TEST-only.

## Overage

The initial configurable price is $0.75 for each **started** block of 1,000 requests:

```text
overageRequests = max(0, successfulRequests - includedRequests)
billableBlocks = ceil(overageRequests / 1,000)
estimatedOverage = billableBlocks × configured block price
```

For example, 63,400 Growth requests produce 13,400 overage requests, 14 billable blocks, and a $10.50 estimate. The Billing dashboard displays 50%, 80%, 100%, and overage-started thresholds.

## Subscription behavior

- `ACTIVE` and `TRIALING`: LIVE use is allowed by the plan.
- `PAST_DUE`: LIVE use continues for the configured grace period (seven days by default), then returns `SUBSCRIPTION_PAST_DUE`.
- Cancel at period end: service continues until the stored paid period ends.
- `CANCELED` after period end or `INCOMPLETE`: LIVE returns `SUBSCRIPTION_INACTIVE`; TEST remains available.
- Upgrades apply immediately using provider proration. Downgrades are scheduled for the next renewal.

Stripe remains the payment/subscription source of truth. Signed, idempotent webhooks synchronize the local record. LocalPrice stores provider IDs and billing metadata, never card details.

## Stripe setup

Create three recurring monthly USD prices, then configure:

```dotenv
BILLING_PROVIDER_SECRET_KEY="sk_test_..."
BILLING_WEBHOOK_SECRET="whsec_..."
BILLING_PRICE_STARTER="price_..."
BILLING_PRICE_GROWTH="price_..."
BILLING_PRICE_BUSINESS="price_..."
BILLING_RETURN_URL="http://localhost:5173/billing"
OVERAGE_PRICE_PER_1000_REQUESTS=0.75
SANDBOX_REQUEST_LIMIT=1000
BILLING_PAST_DUE_GRACE_DAYS=7
```

Register `POST /v1/billing/webhook` for `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.created`, `invoice.paid`, and `invoice.payment_failed`. For local testing:

```powershell
stripe listen --forward-to localhost:3000/v1/billing/webhook
stripe trigger customer.subscription.updated
stripe trigger invoice.payment_failed
```

Use Stripe test mode and its test card `4242 4242 4242 4242` with any future expiry/CVC. No automated test contacts Stripe.
