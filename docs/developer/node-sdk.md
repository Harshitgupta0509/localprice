# Node.js SDK

Package: `@localprice/node` version `0.1.0`.

```bash
npm install @localprice/node
```

```ts
import { LocalPrice } from '@localprice/node';

const localprice = new LocalPrice({
  apiKey: process.env.LOCALPRICE_API_KEY!,
});

const quote = await localprice.quotes.create({
  amount: 49,
  currency: 'USD',
  targetMarket: 'IN',
  productType: 'saas',
  pricingMode: 'localized',
}, {
  idempotencyKey: 'checkout-123',
});

console.log(quote.localized.amount, quote.localized.currency);

const verified = await localprice.quotes.verify(quote.id);
console.log(verified.checkout.amount, verified.checkout.currency);
```

Configuration supports `apiKey`, `baseUrl`, `timeout`, `requestId`, and a conservative `maxRetries`. Mode is derived from the API key.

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
