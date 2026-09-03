# Authentication and environments

All `/v1/prices` requests require:

```http
Authorization: Bearer lp_test_...
```

API keys are project-scoped secrets. Keep them in backend environment variables or a secret manager. Never embed one in JavaScript shipped to a browser, a mobile application, a public repository, logs, screenshots, or support messages.

## TEST versus LIVE

- `lp_test_...` creates TEST quotes and uses a TEST-isolated rate-limit/idempotency context.
- `lp_live_...` creates LIVE quotes and uses a separate LIVE context.
- Mode comes from the key. There is no request-body mode field.
- A TEST key cannot retrieve or verify a LIVE quote, and vice versa.

Use TEST keys during development and LIVE keys only in production.

## Supported values

Source currencies: `USD`, `EUR`, `JPY`, `KRW`, `AED`.

Target market and currency: `IN` and `INR`.

Product types:

- `saas`
- `ai_tool`
- `developer_tool`
- `creator_tool`
- `online_course`
- `gaming`

An archived project and revoked key stop authenticating immediately.
