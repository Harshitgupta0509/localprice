# Node.js SDK

Package: `@localprice/node` version `0.1.0`.

Requires Node.js 20+ and ESM imports. The default API URL is `https://www.localpriceapi.online`; you do not need to configure `baseUrl` for production. Keep the API key on your server, never in browser code.

```bash
npm install @localprice/node
```

```ts
import { LocalPrice, LocalPriceError, generateIdempotencyKey } from '@localprice/node';

const localprice = new LocalPrice({
  apiKey: process.env.LOCALPRICE_API_KEY!,
});

const localizedQuote = await localprice.quotes.create({
  amount: 40,
  currency: 'USD',
  targetMarket: 'IN',
  pricingMode: 'localized',
  productType: 'saas',
}, {
  idempotencyKey: generateIdempotencyKey('localized'),
});

const fxQuote = await localprice.quotes.create({
  amount: 40,
  currency: 'USD',
  targetMarket: 'IN',
  pricingMode: 'fx',
}, {
  idempotencyKey: generateIdempotencyKey('fx'),
});

const stored = await localprice.quotes.retrieve(localizedQuote.id);
const verified = await localprice.quotes.verify(stored.id);
console.log(verified.checkout.amount, verified.checkout.currency);
```

Configuration supports `apiKey`, `baseUrl`, `timeout`, `requestId`, and a conservative `maxRetries`. Mode is derived from the API key.

`amount`, `currency`, and `targetMarket` are required. Set `pricingMode: 'fx'` for direct conversion. In `localized` mode, `productType` is required unless the project supplies a default, and optional `sellerConstraints` apply LocalPrice pricing intelligence within the seller's commercial boundaries. FX mode does not accept seller constraints.

Creation is automatically retried only when the caller supplied an idempotency key. Retrieve and verify are safe to retry. Retry candidates are network failures, timeouts, 429 with `Retry-After`, and temporary 5xx responses. Authentication, validation, quote-expiry, and idempotency-conflict responses are never retried.

Use `generateIdempotencyKey()` when you need a secure per-operation key. Never reuse its result for another checkout or price request.

For direct market-rate conversion, use `pricingMode: 'fx'`; `productType` is optional and `sellerConstraints` are not accepted:

```ts
const fxQuote = await localprice.quotes.create({
  amount: 49,
  currency: 'USD',
  targetMarket: 'IN',
  pricingMode: 'fx',
});
```

Omitting `pricingMode` remains backward-compatible and selects `localized`.

## Access, keys, and supported values

Early access is currently available to selected early users while we are validating the pricing engine.

Request Early Access → organization starts `PENDING` → operator approves → create a project → generate a TEST key → integrate the REST API or Node SDK. TEST and LIVE keys are separate, project-scoped, require approved access, and must remain server-side.

Source currencies are `USD`, `EUR`, `JPY`, `KRW`, and `AED`. The current target market is `IN`, and the target currency is `INR`. FX data is sourced from Frankfurter; clients do not need an FX-provider key and should not call Frankfurter directly.

## Payment boundary

LocalPrice does not process the customer's payment:

```text
foreign/source price → LocalPrice quote → verified INR amount
→ your backend → your Stripe, Razorpay, PayPal, or other gateway
```

Verify the quote server-side immediately before creating payment checkout. Pass the returned `verified.checkout.amount` and `verified.checkout.currency` to your gateway without recalculating them.

## Quota and rate limits

The default free Early Access limit is 1,000 successful operations per UTC calendar month at both organization and project scope. TEST and LIVE share these quotas. Successful quote creation and each successful verification count; retrieval, idempotent create replay, failed validation/authentication, dashboard, docs, health, and readiness requests do not. Counters move to a new UTC calendar-month period automatically and do not roll over. `429 QUOTA_EXCEEDED` includes reset details.

The separate default short-term limit is 30 requests per 60 seconds per project and TEST/LIVE mode. On `429 RATE_LIMIT_EXCEEDED`, inspect `retryAfter` and wait before retrying.

## SDK errors

All SDK failures extend `LocalPriceError`. Inspect stable properties rather than parsing the message:

```ts
try {
  await localprice.quotes.retrieve('quote_...');
} catch (error) {
  if (error instanceof LocalPriceError) {
    console.error({
      name: error.name,
      message: error.message,
      code: error.code,
      status: error.status,
      requestId: error.requestId,
      retryAfter: error.retryAfter,
    });
  }
}
```

Common API codes include `VALIDATION_ERROR`, `API_KEY_MISSING`, `API_KEY_INVALID`, `API_KEY_REVOKED`, `EARLY_ACCESS_REQUIRED`, `PROJECT_ARCHIVED`, `QUOTA_EXCEEDED`, `RATE_LIMIT_EXCEEDED`, `QUOTE_EXPIRED`, `QUOTE_INVALIDATED`, and `IDEMPOTENCY_KEY_CONFLICT`. See [Errors](errors.md) for handling guidance.
