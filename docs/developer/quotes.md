# Quote API

## Create

`POST /v1/prices/quote`

Required fields are `amount`, `currency`, and `targetMarket`. `pricingMode` accepts `localized` or `fx` and defaults to `localized`.

`amount` supports at most four decimal places, matching stored source precision. FX results below INR 0.01 return `422 PRICE_BELOW_MINIMUM`. Localized bounds with no representable positive two-decimal INR price return `422 CONSTRAINT_CONFLICT`.

In localized mode, `productType` may be omitted only when the authenticated project has a default. Seller constraints apply normally. In FX mode, `productType` is optional metadata and `sellerConstraints` are rejected with `400 CONSTRAINT_NOT_SUPPORTED_FOR_FX_MODE`.

The response contains a stable `quoteId`, its `pricingMode`, decimal-string money fields, audit metadata, status, and ISO 8601 timestamps. Quotes are `ACTIVE` until `expiresAt`, then reported as `EXPIRED` without requiring a cleanup job.

## Retrieve

`GET /v1/prices/quotes/{quoteId}`

Use retrieval to display or inspect the stored quote. Retrieval never recalculates pricing. Project and TEST/LIVE ownership are enforced.

## Verify

`POST /v1/prices/quotes/{quoteId}/verify`

Verification is identical for FX and localized quotes. It accepts no client-supplied price. LocalPrice loads the stored quote and returns only its checkout-safe INR amount. Expected failures include:

- `410 QUOTE_EXPIRED`
- `409 QUOTE_INVALIDATED`
- `422 QUOTE_NOT_VALID_FOR_CHECKOUT`
- `404 RESOURCE_NOT_FOUND` for a missing or inaccessible quote

Treat `quoteId` as an opaque public identifier. Do not parse or manufacture it.
