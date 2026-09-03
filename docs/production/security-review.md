# Phase 9 security review

> Historical phase review, not a release approval. The 2026-09-02 final audit
> found unresolved cross-store idempotency/usage consistency and billing-event
> ordering defects. See `final-audit-2026-09-02.md` before onboarding LIVE clients.

Review scope: API-key storage, dashboard credentials/sessions, tenant isolation, quote trust, Redis protections, validation, billing webhooks, CORS, request limits, frontend secrets, and deployment configuration.

## Findings and fixes

1. **Dashboard mutation CORS methods were incomplete.** Browser clients on the configured dashboard origin could not preflight `PUT` or `PATCH`. The allowlist now includes only the methods actually needed: GET, POST, PUT, PATCH, DELETE, and OPTIONS.
2. **Dashboard signup/login lacked distributed attempt limiting.** Both endpoints now use a Redis-backed fixed window keyed by a SHA-256 digest of IP and normalized email. Raw identifiers are not stored. The limiter returns `429 DASHBOARD_AUTH_RATE_LIMITED` with `Retry-After` and fails closed when Redis cannot enforce it.
3. **Production could accept insecure service configuration.** Environment validation now requires HTTPS dashboard/billing return URLs, `rediss://`, Stripe live secret/restricted keys, a webhook secret, and configured price IDs when `NODE_ENV=production`.
4. **Demo plan substitution risk.** Accepting any valid quote ID for any product could let a buyer use a lower-plan quote. AcmeAI now retrieves the stored quote and verifies its trusted USD source amount against the selected plan before checkout verification.
5. **Demo dependency errors could expose parser text.** AcmeAI's browser now maps malformed/non-JSON proxy responses to a fixed safe message. Checkout displays only an allowlisted backend message, including the explicit quote-expiry refresh instruction.

## Verified controls

- API-key secrets and dashboard passwords use salted `scrypt`; only prefixes/hashes/salts are stored.
- Session and CSRF tokens are random; PostgreSQL stores hashes. Production session cookies are Secure/HttpOnly/SameSite and dashboard writes require CSRF.
- Membership and project middleware enforce organization/project isolation; quotes additionally scope by project and TEST/LIVE mode.
- Checkout verification ignores browser prices and reads the stored INR amount.
- Zod strict schemas and bounded request bodies reject malformed/unexpected API input. Prisma parameterization and tagged raw queries avoid concatenated SQL.
- Project/mode rate-limit counters and individual idempotency operations are atomic in Redis. This does not make quote creation, idempotent response persistence, and billing usage atomic across PostgreSQL and Redis; failure after a successful quote write can duplicate work on retry.
- Logs redact authorization, API keys, database/Redis/FX/billing secrets, and Stripe signatures.
- Stripe webhooks require the raw signed payload and recognize already-recorded event IDs; overage invoice creation uses provider idempotency. Event handling and recording are not transactional, and stale/out-of-order events are not reconciled.
- The dashboard contains no LocalPrice secret API key. Complete generated keys are displayed once and not persisted in frontend storage.

## Residual operational risks

- The current npm advisory scan reports `GHSA-ggr8-5vv4-36mx` in `deepmerge-ts`, reached through Prisma's configuration/CLI dependency. The AcmeAI runtime tree is clean. The affected merge path is not exposed to LocalPrice request data, and npm currently offers only a forced Prisma version change rather than a compatible patched stable resolution. Track the advisory and upgrade Prisma after its migration guide and full regression testing; do not use `npm audit fix --force` blindly.
- Dependency and container vulnerability scanning must run in the deployment pipeline.
- Secret rotation, employee access controls, database restores, incident response, and log-retention policies are operator responsibilities.
- A crash can leave a billing usage reservation temporarily outstanding. It under-admits rather than over-consuming Sandbox quota; a future reconciliation job is recommended.
- LocalPrice has no enterprise SSO or formal compliance certification in V1. Do not represent otherwise.
