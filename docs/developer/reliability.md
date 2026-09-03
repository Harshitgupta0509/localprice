# Idempotency, rate limits, and request IDs

## Idempotency

Send a unique key for each logical quote creation:

```http
Idempotency-Key: checkout-session-123
```

The key is scoped to project, TEST/LIVE mode, and quote creation. Repeating the same key and normalized payload returns the original response with `Idempotency-Replayed: true`. Reusing it with different input returns `409 IDEMPOTENCY_KEY_CONFLICT`.

PostgreSQL commits the completed response with the quote and quota. Redis is only an optional completed-response cache (24-hour default); cache failure never invalidates a committed result. Durable identities are not automatically expired in this release. Redis remains required for fail-closed short-term rate limiting. See [Early Access](early-access.md) for recovery and retention semantics.

## Rate limits

The Phase 7 default is 100 requests per 60 seconds per project and mode. Inspect:

- `RateLimit-Limit`
- `RateLimit-Remaining`
- `RateLimit-Reset`
- `Retry-After` on `429`

Back off until `Retry-After`; do not spin or immediately retry.

## Request IDs

Every response includes `X-Request-Id`. You may send a safe identifier containing letters, digits, `.`, `_`, or `-`, up to 64 characters. Record the response request ID with application logs and provide it when contacting support.
