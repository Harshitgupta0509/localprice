# Early Access operator guide

Run the existing operator CLI only on trusted infrastructure with database access.
Organization OWNER/ADMIN roles are customer roles and cannot approve access or edit
quota. Do not wrap this CLI in an unauthenticated HTTP endpoint. Operator identity
uses the OS account name; grant individual OS accounts and protect DB credentials.

```bash
npm run admin -- organizations
npm run admin -- approve ORGANIZATION_UUID
npm run admin -- quota ORGANIZATION_UUID 1000
npm run admin -- quota ORGANIZATION_UUID 5000 PROJECT_UUID
npm run admin -- disable ORGANIZATION_UUID
npm run admin -- revoke-access ORGANIZATION_UUID
npm run admin -- revoke-key API_KEY_UUID
npm run admin -- project-status PROJECT_UUID ARCHIVED
npm run admin -- analytics
npm run admin -- analytics ORGANIZATION_UUID
```

The organizations view is limited to 100 records; pass the last organization UUID
as cursor for the next page. Analytics/feedback expose safe identifiers and signup
contact details only to operators. Approval/status/quota edits have durable audit
records. Revocation disables all current organization keys permanently.

The migration is additive but **all pre-existing organizations become PENDING**.
Review and explicitly approve selected organizations after deployment. No backfill
automatically approves legacy paid accounts. New records default to the free
1,000 limit; records created before that change keep their stored limit (often 10,000)
until you change it. Configure individual limits before approval if needed.

When a workspace reaches 100% of its quota, every address in `PLATFORM_ADMIN_EMAILS`
receives an `[Owner]` email with the organization ID. Customer notices set reply-to to
the first of those addresses, so replies about higher limits reach you.

## Metric definitions

- Successful operations are quote create/verify ledger rows, not HTTP attempts.
- Mode/currency/category breakdowns count those successful operations over 90 days.
- Verification rate = distinct created quotes verified at least once / quotes created
  in the 90-day creation cohort. Repeated verify calls do not inflate the numerator.
- Expired-unverified = expired cohort quotes with no recorded first verification.
  Legacy quotes lack historical verification markers; segment migration-era reports accordingly.
- Repeat project buckets are exactly 1, 2–10, and >10 successful operations (no overlap).
- Weekly active projects use Monday-based UTC weeks. Returning organizations have
  activity inside the last 7/30 days AND earlier in available 90-day history.
- Integration funnel counts projects with >=1 create, >=2 creates, >=1 verify, >=2 verifies.
- Users-in-active-organizations is a membership proxy, not per-human API attribution;
  server-side project keys do not identify which human initiated a call.
- Global HTTP auth failures have no organization attribution. Do not infer identities
  from unverified API keys. HTTP outcomes are best-effort daily aggregates.
- Average HTTP latency (overall and per create/verify/retrieve endpoint) comes from weighted daily sums/counts. Request logs provide individual
  timings for p95 analysis; no approximate p95 is presented as exact.
- Structured FX logs emit fx_cache_hit, fx_cache_miss, fx_provider_call and
  fx_provider_failure; aggregate these in the log platform. They do not expose Redis keys.

## Retention policy

Proposed operating limits: raw request logs 14 days; daily HTTP aggregates 13 months;
successful-operation ledger and quota periods 13 months; feedback 12 months, with
earlier removal on a verified request. Keep quotes and durable idempotency identities
together: preserve recovery/tombstones before any quote/identity purge. The application
does not automatically erase these records yet. Schedule reviewed maintenance and
monitor storage growth; do not claim automatic retention enforcement.

## Validation

```bash
npm ci
npm run prisma:generate
npx prisma validate
npm test
npm run build
npm run dashboard:typecheck
npm run dashboard:build
npm run sdk:build
npm run demo:build
```

Real transaction integration tests require explicit opt-in. They create a random
`lp_ea_test_*` schema on the configured database, apply migrations ONLY there, then
drop only that schema. Prefer a dedicated test database account. FX and rate limiting
are injected in that suite; it does not certify the external FX provider or Redis.
The migration child disables Prisma's database-wide advisory lock only for its
unique disposable schema, avoiding pooler lock contention. Production migrations
retain the normal advisory lock; do not disable it for shared application schemas.

PowerShell: `$env:ALLOW_ISOLATED_DB_TESTS='true'; npx vitest run --config vitest.integration.config.ts`

Production migration: review the SQL, take a backup, then run `npx prisma migrate deploy`.
No Stripe keys, billing prices, webhook registration, or payment method is required.
Frankfurter needs no API credential. TLS Redis, HTTPS dashboard origin, egress to
Frankfurter, and deployment smoke testing remain release gates. Never replace the
production provider with a mock.
