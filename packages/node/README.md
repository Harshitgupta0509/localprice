# @localprice/node

Official Node.js SDK for the LocalPrice regional pricing API.

```bash
npm install @localprice/node
```

Requires Node.js 20 or newer. This is an ESM package: use `import` in an `.mjs` file or a project with `"type": "module"`.

```ts
import { LocalPrice, generateIdempotencyKey } from '@localprice/node';

const localprice = new LocalPrice({
  apiKey: process.env.LOCALPRICE_API_KEY!,
  timeout: 10_000,
});

const quote = await localprice.quotes.create({
  amount: 40,
  currency: 'USD',
  targetMarket: 'IN',
  productType: 'saas',
  pricingMode: 'localized',
}, {
  idempotencyKey: generateIdempotencyKey('checkout'),
});

console.log(`${quote.source.amount} ${quote.source.currency}`);
console.log(`${quote.localized.amount} ${quote.localized.currency}`);

const stored = await localprice.quotes.retrieve(quote.id);
const verified = await localprice.quotes.verify(stored.id);

// Use these backend-verified values when creating payment checkout.
console.log(verified.checkout.amount, verified.checkout.currency);
```

For direct FX conversion, set the explicit mode; `productType` is not required:

```ts
const fxQuote = await localprice.quotes.create({
  amount: 40,
  currency: 'USD',
  targetMarket: 'IN',
  pricingMode: 'fx',
});
```

The `pricingMode` response field is typed as `'localized' | 'fx'`. Existing calls that omit it continue to use localized pricing.

`localized` applies LocalPrice pricing intelligence, project defaults, and any supplied seller constraints. `fx` performs direct conversion and does not accept `sellerConstraints`. Supported source currencies are USD, EUR, JPY, KRW, and AED; V1 targets market IN and currency INR.

Never expose `LOCALPRICE_API_KEY` in browser or mobile code. Mode is inferred from the `lp_test_...` or `lp_live_...` key.

## Configuration

```ts
new LocalPrice({
  apiKey: 'lp_test_...',
  baseUrl: 'https://www.localpriceapi.online', // Default; no override needed in production.
  timeout: 10_000,
  requestId: 'my-service',
  maxRetries: 2,
});
```

Per-request `requestId` overrides the client default. Quote creation is retried only when an idempotency key is supplied. The SDK never creates or reuses an idempotency key implicitly.

## Errors

All SDK errors extend `LocalPriceError` and safely expose `message`, `code`, `status`, `requestId`, and optional `retryAfter`:

- `AuthenticationError`
- `ValidationError`
- `IdempotencyConflictError`
- `RateLimitError`
- `QuoteExpiredError`
- `ServiceUnavailableError`
- `TimeoutError`

No API key or Authorization header is included in errors.

Inspect `error.name`, `error.message`, `error.code`, `error.status`, `error.requestId`, and `error.retryAfter` when present. Approved access is required before project-scoped TEST or LIVE keys can be generated. Keep both key types server-side.

LocalPrice does not process payments. Verify a quote on your backend, then pass `verified.checkout.amount` and `verified.checkout.currency` to your own Stripe, Razorpay, PayPal, or other payment gateway.

## Release checks (maintainers)

From the repository root, run `npm run sdk:test`, `npm run sdk:build`, and `npm run sdk:pack` before publishing. Packing rebuilds the SDK automatically to avoid shipping stale JavaScript. Inspect the file list for unexpected content.

To publish, sign in to npm with an account allowed to publish under the `@localprice` scope, then run `npm publish ./packages/node --access public`. Publishing the SDK is separate from deploying the API to Vercel. Never include API keys or `.env` files in the package.

## Versioning

The SDK follows semantic versioning and starts at `0.1.0`. Before 1.0, minor releases may contain carefully documented API changes. The SDK package version is independent from the REST `/v1` version.
