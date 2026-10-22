# Definitive environment-variable inventory

Legend: **required** means explicitly set; **default** means the validated default is suitable; **mock** means tests provide a safe value. Secret examples are placeholders only.

## LocalPrice API

| Variable | Purpose | Local | Test | Production | Secret | Placeholder |
|---|---|---|---|---|---|---|
| `PORT` | HTTP port | default | default | host-provided | No | `3000` |
| `NODE_ENV` | Runtime policy | `development` | `test` | required | No | `production` |
| `DATABASE_URL` | PostgreSQL/Prisma connection | required | mock | required, isolated + pooled TLS | Yes | `postgresql://USER:PASSWORD@HOST/DB?sslmode=require` |
| `QUOTE_TTL_MINUTES` | Quote validity | default | default | required/reviewed | No | `30` |
| `REQUEST_BODY_LIMIT` | JSON body cap | default | default | required/reviewed | No | `16kb` |
| `CORS_ALLOWED_ORIGINS` | Additional browser origins, comma-separated | optional | empty | explicit | No | `https://app.example.com` |
| `TRUST_PROXY` | Trust reverse-proxy headers | false | false | true only behind trusted proxy | No | `true` |
| `API_DOCS_ENABLED` | Swagger exposure | true/default | true | false unless intended | No | `false` |

## Dashboard authentication

| Variable | Purpose | Local | Test | Production | Secret | Placeholder |
|---|---|---|---|---|---|---|
| `DASHBOARD_ORIGIN` | Allowed dashboard origin | default | mock | required HTTPS | No | `https://app.localprice.example` |
| `DASHBOARD_SESSION_TTL_HOURS` | Session lifetime | default | default | required/reviewed | No | `168` |
| `DASHBOARD_SESSION_COOKIE_NAME` | Session cookie name | default | default | default | No | `localprice_session` |
| `DASHBOARD_AUTH_RATE_LIMIT_REQUESTS` | Auth attempts/window | default | default | required/reviewed | No | `10` |
| `DASHBOARD_AUTH_RATE_LIMIT_WINDOW_SECONDS` | Auth limiter window | default | default | required/reviewed | No | `300` |

The dashboard frontend has no secret or runtime environment variable. It calls relative `/v1` paths; the production reverse proxy must serve the dashboard and API on the same site.

## Redis and traffic reliability

| Variable | Purpose | Local | Test | Production | Secret | Placeholder |
|---|---|---|---|---|---|---|
| `REDIS_URL` | Cache/idempotency/rate-limit/auth Redis | required | mock | required `rediss://` | Yes | `rediss://default:PASSWORD@HOST:6379` |
| `REDIS_CONNECT_TIMEOUT_MS` | Connection timeout | default | default | required/reviewed | No | `5000` |
| `IDEMPOTENCY_TTL_SECONDS` | Optional Redis response-cache TTL, not durable identity retention | default | default | required/reviewed | No | `86400` |
| `RATE_LIMIT_REQUESTS` | Requests per project/mode window | default | default | required/reviewed | No | `30` |
| `RATE_LIMIT_WINDOW_SECONDS` | API limit window | default | default | required/reviewed | No | `60` |

## FX provider

| Variable | Purpose | Local | Test | Production | Secret | Placeholder |
|---|---|---|---|---|---|---|
| `FX_API_BASE_URL` | Frankfurter API origin; no API key is needed | default | mock | required/reviewed | No | `https://api.frankfurter.dev` |
| `FX_REQUEST_TIMEOUT_MS` | Upstream timeout | default | default | required/reviewed | No | `5000` |
| `FX_RETRY_COUNT` | Transient retries | default | zero | required/reviewed | No | `2` |
| `FX_RETRY_BASE_DELAY_MS` | Backoff base | default | mock | required/reviewed | No | `100` |
| `FX_CACHE_TTL_SECONDS` | Valid rate cache time | default | default | required/reviewed | No | `3600` |

Run `npm run verify:fx:frankfurter` as an explicit network check after deployment.
It verifies USD, EUR, JPY, KRW, and AED pair endpoints without affecting normal tests.

## Early Access

| Variable | Purpose | Local | Test | Production | Secret |
|---|---|---|---|---|---|
| `EARLY_ACCESS_MONTHLY_REQUEST_LIMIT` | Default finite org/project monthly quota | 1000 default | 1000 default | Review; per-record overrides via operator CLI | No |
| `RESEND_API_KEY` | Sends 80%/100% quota notice emails through Resend | Optional; unset logs notices | Unset | Recommended | Yes |
| `EMAIL_FROM` | Sender for quota notices, on a domain verified in Resend | Optional | Unset | Required with `RESEND_API_KEY` | No |

Billing variables (`BILLING_*`, `OVERAGE_PRICE_PER_1000_REQUESTS`, `SANDBOX_REQUEST_LIMIT`) are not consumed by active runtime configuration. They are not required, even in production. Approval is mandatory and cannot be enabled by an environment flag. No JWT/session signing secret is used.

## SDK example, AcmeAI, and smoke test

| Variable | Consumer | Purpose | Secret | Placeholder |
|---|---|---|---|---|
| `LOCALPRICE_API_KEY` | Node example + AcmeAI | Backend TEST/LIVE API key | Yes | `lp_test_REPLACE_ME` |
| `LOCALPRICE_BASE_URL` | Node example | API base URL | No | `http://localhost:3000` |
| `LOCALPRICE_API_URL` | AcmeAI | API base URL | No | `http://localhost:3000` |
| `LOCALPRICE_TIMEOUT_MS` | AcmeAI | SDK timeout | No | `5000` |
| `ACMEAI_PORT` | AcmeAI | Demo port | No | `4100` |
| `SMOKE_BASE_URL` | Smoke test | Deployed API URL | No | `https://api.example.com` |
| `SMOKE_TEST_API_KEY` | Smoke test | TEST key only | Yes | `lp_test_REPLACE_ME` |
| `SMOKE_TIMEOUT_MS` | Smoke test | Request timeout | No | `10000` |

Never put secret values in frontend variables, source control, screenshots, tickets, or logs.
