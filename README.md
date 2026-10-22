# LocalPrice API

## Current product: selected Early Access

Early access is currently available to selected early users while we are validating the pricing engine.

New organizations start **PENDING**. Only a LocalPrice operator can approve API access. Both TEST and LIVE require approval; organization/project quotas default to 1,000 free successful operations per UTC calendar month. Owners and admins are emailed at 80% and 100% of quota, and the platform owner is emailed when a workspace reaches 100%.

Read [Early Access](docs/developer/early-access.md) and the [operator guide](docs/production/early-access-operations.md). Run `npm run admin -- approve ORGANIZATION_UUID` only after reviewing the customer. No automatic approval or unlimited access.


LocalPrice creates trusted INR quotes in two deterministic modes: direct market-rate FX conversion, or an India-specific localized recommendation using affordability, product category, seller constraints, and INR-friendly rounding.

```text
$49 USD → LocalPrice → ₹1,499 INR
```

Create a quote from your backend, display its INR recommendation, then verify the quote server-side immediately before checkout. Use only the verified amount and currency when creating payment checkout.

Developer resources:

- [Five-minute Quick Start](docs/developer/quick-start.md)
- [Developer documentation](docs/developer/README.md)
- [Secure checkout integration](docs/developer/checkout-integration.md)
- [Node.js SDK](packages/node/README.md)
- [Postman collection](postman/README.md)
- [OpenAPI](docs/openapi.yaml)

LocalPrice is not a payment processor or a guarantee that a price will maximize revenue. FX mode is conventional currency conversion; localized mode applies configurable business heuristics intended to be refined as the product develops.

Phase 3 adds secure public quote IDs and server-side checkout verification. The stored quote—not a browser-supplied amount—is always the source of truth.

Phase 4 adds organizations, projects, and server-side API keys. Every quote belongs to one project and inherits the authenticated key's `TEST` or `LIVE` mode.

Phase 5 adds production traffic protections: Redis-backed FX caching, atomic quote idempotency, distributed project/mode rate limiting, request correlation IDs, restrictive CORS, security headers, bounded request bodies, dependency readiness, and graceful shutdown.

Phase 6 adds a separate React client dashboard and session-authenticated dashboard API for account access, organizations, memberships, projects, API keys, pricing defaults, quote history, durable usage, settings, and audit activity. Paid plans and billing enforcement are intentionally not included.

Phase 7 adds public integration guides, a development Swagger explorer, a Postman TEST workflow, the typed `@localprice/node` SDK, and a runnable Node example.

The former Phase 8 billing implementation is archived under `archive/billing/`; no billing route, subscription enforcement, or Stripe dependency is active. Historical billing tables are preserved without use.

Phase 9 completes the V1 delivery layer: the separate AcmeAI end-to-end demo, tamper-proof mock checkout acceptance tests, deployment smoke testing, production/security checklists, a complete environment inventory, customer onboarding/support material, and a focused public sales site.

V1 deployment and product resources:

- [AcmeAI integration demo](examples/acme-ai/README.md)
- [Deployment guide](docs/production/deployment.md)
- [Vercel API deployment](docs/production/vercel-deployment.md)
- [Production checklist](docs/production/production-checklist.md)
- [Environment variables](docs/production/environment-variables.md)
- [Security review](docs/production/security-review.md)
- [Client onboarding](docs/customer/onboarding.md)
- [Product limitations](docs/customer/v1-limitations.md)
- [Product overview](docs/sales/product-overview.md)

## API-key authentication

All `/v1/prices` endpoints require:

```http
Authorization: Bearer lp_test_...
```

TEST keys begin with `lp_test_`; LIVE keys begin with `lp_live_`. Keys must be stored only on the client company's backend in environment variables or a secret manager. Never commit them to Git or embed them in browser/mobile frontend code.

LocalPrice stores only an indexed non-secret prefix, a random salt, and a `scrypt` hash. The complete key is displayed once when created. Revoked keys stop authenticating immediately.

## V1 support

- Source currencies: `USD`, `EUR`, `JPY`, `KRW`, `AED`
- Target market: `IN`
- Target currency: `INR`
- Product types: `saas`, `ai_tool`, `developer_tool`, `creator_tool`, `online_course`, `gaming`
- Pricing model: `v1`
- Pricing modes: `localized` (default), `fx`
- Quote lifetime: configurable, 30 minutes by default

## How V1 calculates a recommendation

In `localized` mode:

```text
directFxAmountINR = sourceAmount × currentFxRate
rawRecommendation = directFxAmountINR × affordabilityFactor × categoryFactor
safeRawPrice = clamp(rawRecommendation, effectiveSellerFloor, effectiveSellerCeiling)
recommendedPrice = nearest valid INR-friendly price point
```

The default ceiling is the direct FX-equivalent price. The range starts near 90%–115% of the safe raw recommendation, then is clamped and rounded without crossing seller bounds.

In `fx` mode:

```text
localizedAmountINR = roundHalfUp(sourceAmount × currentFxRate, 2)
```

FX mode does not apply product-category, affordability, seller-constraint, psychological-rounding, or range logic. `productType` is optional; localized-only seller constraints are rejected.

### V1 pricing configuration

| Setting | Value |
|---|---:|
| India affordability factor | 0.35 |
| Range lower factor | 0.90 |
| Range upper factor | 1.15 |

| Product type | Category factor |
|---|---:|
| `saas` | 1.00 |
| `ai_tool` | 1.00 |
| `developer_tool` | 1.10 |
| `creator_tool` | 0.95 |
| `online_course` | 0.85 |
| `gaming` | 0.80 |

These values live in the versioned pricing configuration and are not presented as permanent economic truths.

## Seller constraints

All constraints are optional and belong inside `sellerConstraints`.

- `maximumRegionalDiscountPercent`: prevents a discount larger than the supplied percentage relative to direct FX value.
- `minimumRevenueRetentionPercent`: requires the INR recommendation to retain at least this percentage of direct FX value. This is revenue retention, not accounting profit margin.
- `minimumLocalizedPriceINR`: explicit INR floor.
- `maximumLocalizedPriceINR`: explicit INR ceiling; the direct FX price remains the absolute default ceiling.
- `sellerCostAmount`, `sellerCostCurrency`, `minimumGrossMarginPercent`: optional gross-margin protection. All three must be supplied together. Cost currency can be any supported source currency or `INR`.

When several floors apply, LocalPrice uses the strongest one. A floor above the effective ceiling returns HTTP `422` with code `CONSTRAINT_CONFLICT`; constraints are never silently ignored.

Percentages use values from 0 to 100, for example `35` means 35%. Gross-margin protection is limited to 0–95% in V1.

## API

### Health

```http
GET /health
```

```json
{ "status": "ok" }
```

`/health` only proves that the process is alive. `GET /ready` verifies both PostgreSQL and Redis and returns `{ "status": "ready" }` only when LocalPrice can uphold persistence, rate-limiting, and idempotency guarantees; otherwise it returns `503`.

### Create a quote

```http
POST /v1/prices/quote
Authorization: Bearer lp_test_...
Idempotency-Key: quote-checkout-123
Content-Type: application/json
```

```json
{
  "amount": 49,
  "currency": "USD",
  "targetMarket": "IN",
  "productType": "saas",
  "pricingMode": "localized",
  "sellerConstraints": {
    "maximumRegionalDiscountPercent": 70,
    "minimumRevenueRetentionPercent": 30,
    "minimumLocalizedPriceINR": 1299,
    "maximumLocalizedPriceINR": 3000
  }
}
```

Illustrative response shape using a mocked FX rate that converts USD 49 to INR 4,300:

```json
{
  "data": {
    "quoteId": "quote_kN0cRjTQY0wJ8A6wE5b5FDzQ",
    "status": "ACTIVE",
    "mode": "TEST",
    "pricingMode": "localized",
    "sourceAmount": "49.0000",
    "sourceCurrency": "USD",
    "localizedAmount": "1499.00",
    "localizedCurrency": "INR",
    "targetMarket": "IN",
    "productType": "saas",
    "pricingModelVersion": "v1",
    "fx": {
      "rate": "87.7551020408",
      "provider": "frankfurter",
      "asOf": "2026-08-30T00:00:00.000Z",
      "convertedAmount": "4300.00"
    },
    "adjustments": {
      "affordabilityFactor": "0.350000",
      "categoryFactor": "1.000000",
      "rawRecommendedAmount": "1505.00"
    },
    "constraints": {
      "effectiveFloor": "1299.00",
      "effectiveCeiling": "3000.00",
      "effectiveFloorConstraint": "minimum_localized_price",
      "appliedConstraints": [
        { "type": "maximum_regional_discount", "amount": "1290.00" },
        { "type": "minimum_revenue_retention", "amount": "1290.00" },
        { "type": "minimum_localized_price", "amount": "1299.00" },
        { "type": "direct_fx_ceiling", "amount": "4300.00" },
        { "type": "maximum_localized_price", "amount": "3000.00" }
      ],
      "constraintsSatisfied": true
    },
    "recommendation": {
      "amount": "1499.00",
      "currency": "INR",
      "range": { "min": "1299.00", "max": "1699.00" }
    },
    "rounding": { "strategy": "nearest_local_price_point" },
    "createdAt": "2026-08-30T00:00:00.000Z",
    "expiresAt": "2026-08-30T00:30:00.000Z"
  }
}
```

Actual FX values and timestamps vary. Money and rates are serialized as decimal strings to preserve precision. `appliedConstraints` contains each calculated floor and ceiling in real responses.

### Production request flow

```text
Client backend
  → LocalPrice authentication + Redis rate-limit check
  → PostgreSQL completed-response lookup (when Idempotency-Key is supplied)
  → pricing engine → Redis FX cache or external FX provider (new requests only)
  → PostgreSQL transaction: recheck access + identity, enforce quotas, persist quote + usage + response
  → quote response
```

Redis contains temporary FX/response caches and rate-limit counters. PostgreSQL is authoritative for access, quotas, business operations, quotes, and completed idempotency identities.

Idempotency is scoped by project, TEST/LIVE mode, endpoint, and hashed client key. The normalized payload fingerprint detects conflicts (`409 IDEMPOTENCY_KEY_CONFLICT`). The completed response, quote, successful-operation ledger, and quotas commit together under database locks and a unique identity. Retry returns the original response with `Idempotency-Replayed: true` without consuming quota again, including after Redis cache failure. Durable identities do not expire automatically; the 24-hour TTL applies only to the optional Redis response cache. Redis outages still fail closed at the separate short-term rate limiter. See [Early Access](docs/developer/early-access.md).

Rate limiting uses one atomic Redis counter at `rl:{projectId}:{TEST|LIVE}`. The default is 30 requests per 60 seconds, independently scoped by project and mode. Protected responses include `RateLimit-Limit`, `RateLimit-Remaining`, and `RateLimit-Reset`; exceeded requests also include `Retry-After` and return `429 RATE_LIMIT_EXCEEDED`. Protected endpoints fail closed with `503 REDIS_UNAVAILABLE` when Redis cannot enforce the limit. Public `/health` remains available.

Every response includes `X-Request-Id`. A caller ID is preserved only when it contains 1–64 letters, digits, dots, underscores, or hyphens; otherwise LocalPrice generates a cryptographically random ID. Error bodies include the same `requestId` for support correlation.

### Retrieve a quote

```http
GET /v1/prices/quotes/{quoteId}
Authorization: Bearer lp_test_...
```

Returns the stored recommendation and the same audit metadata recorded at quote creation time.

An `ACTIVE` database record is reported as `EXPIRED` whenever the current server time is later than `expiresAt`. This is enforced during reads and verification and does not require a background job.

### Verify a quote for checkout

```http
POST /v1/prices/quotes/{quoteId}/verify
Authorization: Bearer lp_test_...
```

No request body or checkout amount is required. A successful response contains only trusted values read from the stored quote:

```json
{
  "data": {
    "valid": true,
    "quoteId": "quote_kN0cRjTQY0wJ8A6wE5b5FDzQ",
    "status": "ACTIVE",
    "checkout": {
      "amount": "1499.00",
      "currency": "INR"
    },
    "expiresAt": "2026-08-30T00:30:00.000Z"
  }
}
```

Expired quotes return `410 QUOTE_EXPIRED`, invalidated quotes return `409 QUOTE_INVALIDATED`, and internally inconsistent records return `422 QUOTE_NOT_VALID_FOR_CHECKOUT`.

## Secure checkout integration

```text
Client backend → LocalPrice create quote
Browser        ← display localized amount + retain quoteId
Browser        → client backend sends quoteId when user clicks Buy
Client backend → LocalPrice verify quoteId
Client backend → payment provider using verified checkout amount/currency
```

Never create a payment session from an amount supplied by the browser. The browser is not a pricing authority. LocalPrice does not process payments; it supplies the trusted amount that the client's backend can pass to Stripe, Razorpay, Paddle, or another provider.

## Client dashboard

The dashboard is a separate React + TypeScript application in `dashboard/`. Vite keeps it lightweight and lets the existing Express API remain the only backend. During development, Vite proxies `/v1` to Express.

Dashboard authentication and pricing API authentication are deliberately separate:

- Dashboard users authenticate with email/password. Passwords use salted scrypt hashes.
- A random opaque session token is stored only as an HttpOnly, SameSite cookie. PostgreSQL stores only its SHA-256 hash.
- Mutations require a separate `X-CSRF-Token`, checked against the session's stored hash.
- OWNER and ADMIN may manage projects, API keys, pricing rules, and organization settings. MEMBER is read-only.
- Every organization and project is resolved through the authenticated user's membership. Frontend IDs never grant access by themselves.
- Complete `lp_test_...` and `lp_live_...` keys appear only in the creation/rotation response and transient UI state. Only the salt and scrypt hash are persisted.

Project pricing precedence is:

```text
explicit request-level field > project pricing default > global LocalPrice default
```

Constraint fields merge individually, so an explicit request floor can override the project floor while retaining an unrelated project ceiling. Saved rules use the same validation as quote constraints.

Successful business operations, quote creation, quota increments, and durable idempotency results commit together in PostgreSQL. Secondary HTTP outcome/latency aggregates cannot fail an already successful quote. TEST/LIVE identities are isolated but share finite organization/project monthly quotas.

Important dashboard actions write safe audit records containing actor, organization, action, resource, and timestamp—never API-key or session secrets.

The full HTTP contract is in [`docs/openapi.yaml`](docs/openapi.yaml).

## Development organization and key management

Management is intentionally available only through a local CLI—there are no unauthenticated public management endpoints.

Create `Demo Company`, `Demo Production`, and one TEST plus one LIVE key:

```powershell
npm run admin -- create-demo
```

The two complete keys are printed once. Store them immediately. To create Project B and a key, use the organization ID returned above:

```powershell
npm run admin -- create-project <organizationId> "Project B"
npm run admin -- create-key <projectBId> TEST
```

Create another organization or revoke a key:

```powershell
npm run admin -- create-organization "Another Company"
npm run admin -- revoke-key <apiKeyId>
```

Revocation is idempotent and does not delete the key, project, or historical quotes. CLI metadata never includes stored hashes or salts.

### Authenticated curl example

```bash
curl -X POST http://localhost:3000/v1/prices/quote \
  -H "Authorization: Bearer $LOCALPRICE_API_KEY" \
  -H "Idempotency-Key: quote-checkout-123" \
  -H "Content-Type: application/json" \
  -d '{
    "amount": 49,
    "currency": "USD",
    "targetMarket": "IN",
    "productType": "saas"
  }'
```

Set `LOCALPRICE_API_KEY` in your shell or secret manager; never replace it with a real key in repository files.

## FX provider and cache

The service depends on the internal `FxProvider` interface, not a provider-specific API. V1 uses Frankfurter's v2 pair endpoint (`GET /v2/rate/{SOURCE}/INR`), which requires no API key. Its `{ date, base, quote, rate }` payload is validated, requests time out, and upstream failures return controlled `502` errors. Transient network errors, timeouts, HTTP 429, and provider 5xx responses receive a small exponential-backoff retry; non-recoverable 4xx and invalid payloads are not retried. Automated tests always mock external FX access.

The caching decorator checks `fx:{SOURCE}:INR` before calling the provider and caches validated results for one hour by default. A cache failure is non-fatal and falls back to the provider. A valid cache hit avoids the provider entirely. If no valid cache exists and the provider is unavailable, LocalPrice returns controlled `FX_PROVIDER_UNAVAILABLE` behavior.

[Frankfurter](https://frankfurter.dev/) needs no API key. `FX_API_BASE_URL` defaults to `https://api.frankfurter.dev`; override it only for a trusted compatible deployment. A different provider can be introduced by implementing `FxProvider` without changing the pricing engine.

Normal tests never call the public provider. To make the explicit live check for
USD, EUR, JPY, KRW and AED, run:

```bash
npm run verify:fx:frankfurter
```

## Setup

Requires Node.js 20+, PostgreSQL/Neon, and Redis (TLS is recommended for hosted Redis).

```powershell
npm install
Copy-Item .env.example .env
npm run prisma:generate
npx prisma migrate deploy
npm run dev
```

In a second terminal, start the dashboard and open `http://localhost:5173`:

```powershell
npm run dashboard:dev
```

Build production dashboard assets with `npm run dashboard:build`.

Environment variables:

```dotenv
PORT=3000
NODE_ENV=development
DATABASE_URL="postgresql://..."
FX_API_BASE_URL="https://api.frankfurter.dev"
FX_REQUEST_TIMEOUT_MS=5000
FX_RETRY_COUNT=2
FX_RETRY_BASE_DELAY_MS=100
FX_CACHE_TTL_SECONDS=3600
QUOTE_TTL_MINUTES=30
REDIS_URL="rediss://default:password@host:6379"
REDIS_CONNECT_TIMEOUT_MS=5000
IDEMPOTENCY_TTL_SECONDS=86400
RATE_LIMIT_REQUESTS=30
RATE_LIMIT_WINDOW_SECONDS=60
REQUEST_BODY_LIMIT=16kb
CORS_ALLOWED_ORIGINS=""
DASHBOARD_ORIGIN="http://localhost:5173"
DASHBOARD_SESSION_TTL_HOURS=168
DASHBOARD_SESSION_COOKIE_NAME="localprice_session"
TRUST_PROXY=false
```

An empty CORS allowlist rejects cross-origin browser calls while continuing to support server-to-server clients that send no `Origin` header. Secret LocalPrice keys must remain server-side. Set `TRUST_PROXY=true` only behind a trusted reverse proxy.

On `SIGINT` or `SIGTERM`, LocalPrice first stops accepting HTTP traffic, then disconnects Prisma and Redis before the process exits. Production logs are structured JSON and redact authorization headers, API keys, passwords, tokens, provider keys, and database/Redis URLs.

For a new development migration use `npx prisma migrate dev --name migration_name`. For an existing environment, apply committed migrations with `npx prisma migrate deploy`.

## Verification

```powershell
npm run build
npm test
```

Start production-compiled output with:

```powershell
npm run build
npm start
```
