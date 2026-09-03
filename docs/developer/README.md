# LocalPrice developer documentation

LocalPrice turns a global product price into either a direct FX INR conversion or a seller-safe India-specific recommendation, then preserves it in a verifiable quote.

```text
$49 USD → LocalPrice → ₹1,499 INR
```

## Start here

1. [Quick Start](quick-start.md) — create and verify a TEST quote in minutes.
2. [Authentication and environments](authentication.md) — API keys, TEST/LIVE mode, and supported values.
3. [Quote API](quotes.md) — create, retrieve, and verify quotes.
4. [Checkout integration](checkout-integration.md) — use the trusted amount with a payment provider.

## Complete guide

- [Seller constraints and project pricing rules](pricing-rules.md)
- [Idempotency, rate limits, and request IDs](reliability.md)
- [Errors](errors.md)
- [Node.js SDK](node-sdk.md)
- [cURL examples](curl-examples.md)
- [Production best practices](production-best-practices.md)
- [Early Access, approval, and quotas](early-access.md)
- [Production deployment](../production/deployment.md)
- [Client onboarding](../customer/onboarding.md)
- [V1 limitations](../customer/v1-limitations.md)
- [OpenAPI reference](../openapi.yaml)
- Development API explorer: `http://localhost:3000/docs`

LocalPrice does not process payments. Secret API keys are intended only for trusted backend environments.
