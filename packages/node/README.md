# @localprice/node

Official Node.js SDK for the LocalPrice regional pricing API.

```bash
npm install @localprice/node
```

Requires Node.js 20 or newer.

```ts
import { LocalPrice, generateIdempotencyKey } from '@localprice/node';

const localprice = new LocalPrice({
  apiKey: process.env.LOCALPRICE_API_KEY!,
  timeout: 10_000,
});

const quote = await localprice.quotes.create({
  amount: 49,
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
  amount: 49,
  currency: 'USD',
  targetMarket: 'IN',
  pricingMode: 'fx',
});
```

The `pricingMode` response field is typed as `'localized' | 'fx'`. Existing calls that omit it continue to use localized pricing.

Never expose `LOCALPRICE_API_KEY` in browser or mobile code. Mode is inferred from the `lp_test_...` or `lp_live_...` key.

## Configuration

```ts
new LocalPrice({
  apiKey: 'lp_test_...',
  baseUrl: 'https://api.localprice.dev',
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

## Versioning

The SDK follows semantic versioning and starts at `0.1.0`. Before 1.0, minor releases may contain carefully documented API changes. The SDK package version is independent from the REST `/v1` version.
