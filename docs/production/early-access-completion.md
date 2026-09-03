# LocalPrice Early Access completion report

Implemented and verified locally. This is not a production-deployment approval.

## A. Product scope changes

Active billing routes, subscription checks, paid plans, checkout/portal UI and Stripe
dependency are removed. Reference code, obsolete tests and billing documentation
are preserved under `archive/billing/`. Historical database tables are untouched.
The retired Redis-only idempotency coordinator and old request-usage middleware
are under `archive/legacy-reliability/`. Neither archive is built or run by tests.
Both pricing modes, five currencies, seller constraints and secure verification remain.

## B. Early Access architecture

Signup/organization creation assigns PENDING plus a finite 10,000 monthly default.
Only the trusted operator CLI can approve, disable, revoke or change quotas.
Customer OWNER/ADMIN roles cannot self-approve or restore an operator-disabled project.
TEST/LIVE keys remain hashed, isolated and revocable. Both require approval and share
organization/project monthly quotas. A successful create or verify uses one unit
at BOTH scopes; replay, retrieval, failures and non-business traffic use none.
UTC calendar-month rows provide reset without a scheduled reset job. Quota edits
never erase usage. Exhaustion returns HTTP 429 QUOTA_EXCEEDED with reset details.
Redis burst limiting is separate. Feedback uses membership checks, CSRF and validation.

## C. Analytics implemented

- Adoption: users, organizations, approved organizations, active-status projects,
  total projects/API keys, and users in active organizations (membership proxy,
  not individual human API attribution).
- Successful activity: creates, verifies, total operations, current-month operations,
  project counts/active days/last activity, daily activity and weekly active projects.
- Activity/returning organizations: 7-day and 30-day windows with prior activity
  within the available 90-day history. Repeat project buckets: 1, 2–10, >10 operations.
- Pricing: localized/FX counts and percentages; USD/EUR/JPY/KRW/AED counts;
  localized product-category breakdown.
- Quote behavior: created, retrieved, uniquely verified, expired-unverified and
  distinct-quote verification rate. Repeated verification is a separate operation
  but does not inflate distinct verification rate.
- Integration depth: projects with first quote, multiple quotes, verification and
  repeated verification, alongside project/key/adoption counts.
- HTTP: attempts, success, replay, errors/error rate, validation/auth/FX/expiry/
  quota/rate-limit/server/access failures; average latency overall and by endpoint.
- Capacity: durable organization/project used, limit, remaining and reset date.
- Feedback: usefulness rating, optional comment/project/quote, timestamp and scope.
- Operator view: signup contacts, organization/project names and access status;
  safe scoped analytics, recent operations and feedback, never raw existing keys.
- FX operations: structured cache-hit, cache-miss, provider-call and provider-failure
  log events. These are log-platform counters, not a new analytics database pipeline.

Most activity charts use 90 days; adoption totals and current quota have different
explicit windows. HTTP aggregates are best effort. Raw request timings support
external p95 analysis; no p95 is computed or claimed by this dashboard.

## D. Durable idempotency fix

PostgreSQL has a unique identity on project + TEST/LIVE + endpoint + hashed key.
Organization/project locks serialize admission. The quote, both quota increments,
business-operation ledger and completed response commit in one transaction.
Input fingerprint mismatch returns 409. Replays read the original stored response,
including when FX is unavailable, and still recheck access/key status.
Redis response caching happens only after commit; a failure is logged, not returned
as quote failure. Durable identities have no automatic TTL. Requests without an
idempotency key cannot be deduplicated after an ambiguous network failure.

Real PostgreSQL failure injection passed: commit quote, fail Redis cache write,
construct a new service instance, retry same key, recover original quote, one quote
and one quota unit. Five simultaneous identical requests also produced one quote.

## E. Usage consistency

Authoritative success analytics and quotas commit with the quote. If ledger insertion
fails before commit, everything rolls back; a retry can safely perform the operation.
If secondary HTTP aggregation fails after response completion, it logs a failure,
leaves the successful response unchanged and cannot duplicate the quote. Success
analytics remain recoverable from the ledger; failure-only HTTP statistics may have
gaps during outages. Graceful shutdown drains pending HTTP metric writes.

## F. Environment

Explicit infrastructure values: DATABASE_URL and REDIS_URL. Frankfurter requires no API key; production
also requires NODE_ENV=production and an HTTPS DASHBOARD_ORIGIN; REDIS_URL must use
rediss://. PORT defaults to 3000. CORS/proxy configuration must match the deployment.
EARLY_ACCESS_MONTHLY_REQUEST_LIMIT defaults to 10000 for NEW records; existing limits
are edited through the CLI. Other optional/defaulted configuration includes quote
TTL, body cap, session/auth limits, rate-limit window, FX URL/cache/timeouts/retries,
Redis connection timeout, response-cache TTL and docs exposure.
All BILLING_* variables, OVERAGE_PRICE_PER_1000_REQUESTS and SANDBOX_REQUEST_LIMIT
are unused. Retired Redis idempotency wait/lock settings were removed too.
See `environment-variables.md` and `.env.example` for the secret-free full inventory.

## G. Dashboard changes

Billing route/page/navigation removed. Usage & Analytics now shows approval status,
finite quota/reset, project allocations, activity breakdowns, quote funnel, errors,
latency, returning activity and recent operations. Feedback is a small scoped form.
Pending organizations cannot create/rotate keys; dashboard visibility remains.
Emil design-engineering guidance informed restrained charts, clear feedback/loading
states and focus styles without a whole-site redesign. Browser visual QA was not
performed as part of this final verification run.

## H. Landing page

Paid-plan cards were replaced with approval, controlled-capacity and integration
content. README, developer guides, static/AI-friendly docs and sales copy agree:

> Early access is currently available to selected early users while we are validating the pricing engine.

There is no promise of permanent free or unlimited access.

## I. Tests

Final non-billing suite: 177 passed, 0 failed, 0 skipped across 16 files, including
SDK, demo, dashboard API, security, rate-limit, FX/cache, both pricing modes and
quote lifecycle regressions. Real PostgreSQL suite: 14 passed, 0 failed, 0 skipped.
Combined: **191 passed / 0 failed / 0 skipped**. Obsolete billing and Redis-only
coordinator tests were archived rather than counted.

Integration migrations ran only in a random disposable lp_ea_test_* schema on the
configured Neon database, removed afterward. FX and burst limiting were injected;
this suite is not a real external FX/Redis or deployed end-to-end certification.
Integration sources are also included in TypeScript checking.

## J. Build/audit results

- Backend TypeScript/production build: passed.
- Dashboard TypeScript and Vite production build: passed.
- Node SDK build/tests: passed.
- AcmeAI demo build/tests: passed.
- Prisma generation and schema validation: passed; isolated migration deploy passed.
- Public and dashboard OpenAPI validation: passed with 37 lint warnings, including
  pre-existing dashboard operation metadata/error-response gaps. No lint script exists.
- Compatible qs update applied; Stripe removed. Root audit still reports 3 high
  package entries for one deepmerge-ts advisory through Prisma configuration/tooling.
  The production-install audit reports these too, so this is not a clean runtime
  dependency scan. No application request path imports that configuration merge
  utility; do not execute untrusted Prisma configurations. A reviewed compatible
  Prisma fix or explicit operator risk acceptance is still required; no forced
  incompatible version change was applied. AcmeAI audit: 0 vulnerabilities.

## K. Remaining rollout gates

1. Run the real Frankfurter verification for all five currencies and prove both
   pricing modes against the deployed environment. No production mocks.
2. Review/backup/apply the additive production migration and deploy the new code.
   **All existing organizations become PENDING.** Explicitly set limits and approve
   selected organizations. No production migration or access approval was performed.
3. Verify deployed HTTPS/same-origin dashboard routing, landing /signup CTA routing,
   Redis TLS/readiness, authentication and approved TEST-key end-to-end flows.
   No deployed URL/authorized TEST key was supplied for that verification.
4. Resolve or formally accept the Prisma advisory; rotate credentials previously
   pasted into conversation before rollout and use a secret manager.
5. Configure log retention/monitoring and reviewed data maintenance. Retention is a
   documented policy, not an automatic purge implementation; preserve durable
   idempotency recovery when eventually archiving quotes. Watch database growth.

Operator commands and validation steps: `early-access-operations.md`.
