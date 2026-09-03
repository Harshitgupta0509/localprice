# Production integration checklist

- [ ] Keep the LocalPrice API key only on trusted backend infrastructure.
- [ ] Use a TEST key for development and a LIVE key only in production.
- [ ] Send a unique idempotency key for retry-safe quote creation.
- [ ] Never reuse one idempotency key for unrelated requests.
- [ ] Never trust a frontend-supplied checkout amount or currency.
- [ ] Verify `quoteId` from your backend immediately before payment checkout.
- [ ] Use only `verified.checkout.amount` and `verified.checkout.currency`.
- [ ] Handle `QUOTE_EXPIRED` by creating and displaying a new quote.
- [ ] Respect rate-limit headers and `Retry-After`.
- [ ] Use bounded HTTP timeouts.
- [ ] Log the LocalPrice `X-Request-Id`, never the API key.
- [ ] Rotate and revoke keys through the dashboard.
- [ ] Monitor `/ready` for deployment traffic routing; use `/health` only for process liveness.
- [ ] Pin an SDK version and review its release notes before upgrades.

The REST API version (`/v1`) and SDK package version are separate. SDK releases follow semantic versioning; API compatibility is documented independently.
