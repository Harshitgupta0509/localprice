# LocalPrice V1 final audit — 2026-09-02

**Verdict: NOT PRODUCTION READY. Do not distribute LIVE keys yet.**

This is a local repository audit, not a certification of the deployed environment.
No deployment URL or safe deployed TEST key was configured. No real payments,
production quote writes, destructive migrations, or production outages were performed.
Changes made during this audit are local and have not been deployed.

## Evidence boundaries

- Real Neon: SELECT 1 succeeded; Prisma reports all seven migrations applied.
- Real Upstash: PING, isolated cache miss/write/hit with TTL 120 seconds, idempotency replay/conflict, and rate-limit boundary operations succeeded. Temporary keys were removed.
- Cache probe used an injected upstream and a unique audit cache namespace. It does **not** prove ExchangeRate API credentials or real rates work.
- Redis outage used an unused local port, not an outage of the configured service. Before the fix a request was still pending after 2,220 ms; afterward it rejected in 7 ms.
- API and dashboard Supertest suites use mocked persistence/dependencies. SDK tests mock HTTP. The demo suite injects a client fixture. Their names do not turn them into live end-to-end tests.
- Healthy-path concurrent idempotency is tested, but failure injection proves duplicate side effects after finalization failure. Passing regression tests do not override this finding.
- No real FX-provider call, browser onboarding, Stripe sandbox checkout/webhook delivery, external-client-to-deployment integration, deployed smoke, or actual-host shutdown test completed.
- Performance evidence is limited to lightweight concurrent unit checks and small real Redis operations. No production quote latency or load/SLO claim is supported.

## Final test evidence

Final command: `npm test -- --reporter=default --reporter=json --outputFile=.audit-test-results.json`.
Vitest JSON reports **40 suites, 18 files, 197 tests, 197 passed, 0 failed, 0 pending/skipped, 0 todo**.
The 40 suite count includes file-level suites and 22 named describe blocks. Runtime: 22.87 seconds.

| File | Tests |
|---|---:|
| tests/api.test.ts | 54 |
| tests/api-key.test.ts | 8 |
| tests/billing-service.test.ts | 7 |
| tests/billing.test.ts | 20 |
| tests/dashboard-data.test.ts | 4 |
| tests/dashboard-rules.test.ts | 3 |
| tests/dashboard.test.ts | 9 |
| tests/demo-e2e.test.ts | 5 |
| tests/fx-cache.test.ts | 7 |
| tests/fx-provider.test.ts | 4 |
| tests/idempotency.test.ts | 9 |
| tests/pricing-engine.test.ts | 31 |
| tests/production-env.test.ts | 2 |
| tests/quote-lifecycle.test.ts | 6 |
| tests/rate-limit.test.ts | 5 |
| tests/reliability.test.ts | 5 |
| tests/security-hardening.test.ts | 3 |
| packages/node/test/client.test.ts | 15 |

An earlier full run had one failure: the wrong-secret test could accidentally replace
the final key character with itself. The mutation now always changes the character;
the affected suite and final complete suite pass. The security check was not weakened.

## Commands and checks

| Command/check | Result |
|---|---|
| npm ci (root) | PASS: 278 packages added; lockfile preserved; advisories below |
| npm ci (examples/acme-ai) | PASS: 86 packages added; that scan reported zero advisories |
| npm ls --depth=0; npm ls qs deepmerge-ts | PASS: dependency tree resolves |
| npm run prisma:generate | PASS after clean install; Prisma Client 6.19.3 |
| npx prisma validate | PASS |
| npx prisma migrate status | PASS against Neon: seven applied migrations |
| npm run build | PASS after Prisma generation |
| npm run dashboard:typecheck | PASS |
| npm run dashboard:build | PASS: 54 modules; JS 260.87 kB / gzip 81.87 kB |
| npm run sdk:build | PASS, including within demo build |
| npm run sdk:pack | PASS: dry-run package has 19 files, exports and declarations |
| npm run demo:build | PASS |
| npx --yes @redocly/cli@2 lint docs/openapi.yaml docs/dashboard-openapi.yaml | PASS with 37 warnings; six original path-parameter errors fixed |
| Postman JSON parse / request inspection | PASS: six requests, both modes; actual collection run NOT TESTED |
| npm test / final JSON run | PASS; counts above |
| npm audit --omit=dev | FAIL: three high and one moderate dependency findings |
| npm start | FAIL: required FX_API_KEY missing; compiled entrypoint exists |
| npm run smoke | BLOCKED: sandbox subprocess failure; escalation denied for an unverified external credential destination. URL/key also absent; no deployed request was sent |
| Lint / formatter check | NOT CONFIGURED; not a pass |
| Secret scan | No real secret found in scanned source candidates; scope limitations below |
| Isolated idempotency finalization fault | FAIL: two attempts executed two side effects |
| Isolated billing completion fault | FAIL: two attempts executed two side effects after completion errors |
| Isolated subscription probes | FAIL: stale invoice can set ACTIVE without status guard; expired ACTIVE subscription accepted |

Prisma engine/network, esbuild subprocess, and npm cache sandbox failures were rerun
with approval where permitted. An initial build before Prisma generation failed;
the documented generate-before-build sequence passes. Install output warns that
Prisma, engines, client, esbuild, and Scarf scripts are not covered by npm allowScripts;
review that install policy in CI. No arbitrary dependency upgrades were performed.

## Defect register

| Severity | Component | Finding / impact | Status and action |
|---|---|---|---|
| HIGH | src/services/idempotency.service.ts | A quote can commit before Redis response completion fails; catch releases the lock. Retry duplicates work. Processing locks can also expire without renewal. | OPEN. Couple durable idempotency identity/result to the database operation, with recovery and uniqueness; a longer Redis TTL is insufficient. Fault injection: two requests, two side effects. |
| HIGH | src/services/billing-usage.service.ts | Quote operation and usage completion are separate commits. Completion failure returns error after success, then releases reservation; crashes can strand reservations. | OPEN. Atomic operation/usage accounting or durable recovery required. Fault injection executed two operations despite two errors. |
| HIGH | src/services/billing.service.ts; billing/billing-provider.ts | Webhook side effects precede event recording; no event freshness/order reconciliation. invoice.paid can overwrite canceled state; repeated payment failures reset grace start. | OPEN. Reconcile authoritative subscription state and make event processing race-safe; test reorder, duplicates, and crashes in sandbox. Probe confirmed unguarded ACTIVE update. |
| HIGH | src/services/billing-policy.service.ts | ACTIVE/TRIALING bypass currentPeriodEnd; stale subscriptions can continue indefinitely, charging usage to old periods. | OPEN. Define bounded renewal/grace reconciliation and test missed webhook/renewal boundaries. Expired ACTIVE fixture was accepted. |
| HIGH | Deployment configuration | FX credential absent; compiled API does not start with current environment. Stripe/URLs not configured locally; deployment cannot be verified. | OPEN. Configure providers, safe sandbox deployment, and run full onboarding/smoke before live rollout. |
| HIGH | src/services/billing-policy.service.ts | LIVE calls could use a missing/SANDBOX subscription. | FIXED locally: paid subscription required, HTTP 402; regression tests. |
| HIGH | src/domain/pricing/inr-rounding.ts | Rounding fractional seller bounds could escape ceiling/floor (1.005–1.006 became 1.01). | FIXED locally: round floor upward/ceiling downward to valid cents; reject impossible positive-cent intervals. |
| HIGH | src/lib/redis.ts | Offline queue plus indefinite reconnect could leave HTTP requests pending during outage. | FIXED locally: offline queue disabled and bounded connection attempt; future requests reconnect. Local outage probe rejects promptly. Existing established-socket blackhole behavior not proven. |
| HIGH | src/lib/logger.ts | Cookie/session headers were not explicitly redacted. | FIXED locally: request/response/top-level cookie paths redacted; regression checks actual serialized logs. |
| MEDIUM | src/domain/quotes/quote-lifecycle.ts | Quote remained usable at the exact expiresAt instant. | FIXED locally: >= comparison and exact-boundary test. |
| MEDIUM | src/schemas/quote.schema.ts; quote.service.ts | Source precision could exceed stored four decimals; tiny FX conversions could produce zero-price quotes. | FIXED locally: reject excess source decimals; reject nonpositive rounded FX price with 422. OpenAPI/quote docs updated. |
| MEDIUM | docs/dashboard-openapi.yaml | Revoke/rotate paths omitted six required parameter declarations. | FIXED locally: shared UUID parameter and path references. |
| MEDIUM | package-lock.json | npm audit: deepmerge-ts stack-exhaustion advisory through Prisma CLI/config (three high entries); qs 6.15.3 has one moderate entry covering two advisories. | OPEN. Review compatible remediation and regression-test. No request-reachable deepmerge exploit demonstrated; Express uses JSON/simple query parsing here. Do not force a Prisma downgrade. |
| MEDIUM | src/server-lifecycle.ts | No bounded drain deadline or explicit log-flush verification; real host SIGTERM/SIGINT not exercised. | OPEN operational validation: hung requests can delay shutdown; verify host grace deadline, forced-close policy, and log drain. |
| MEDIUM | docs/dashboard-openapi.yaml | Reference remains partial: missing full body/response schemas and some implemented routes. | OPEN documentation debt. Validator has 35 dashboard warnings plus two public health/readiness 4xx-style warnings. |
| LOW | tests/api-key.test.ts | Random wrong-secret test sometimes used the original final character. | FIXED locally: guaranteed different replacement. |
| LOW | docs/production/production-checklist.md; scripts/smoke-test.ts | Stale migration count and smoke covered only localized mode. | FIXED locally: seven migrations; eight-step two-mode smoke with create/retrieve/verify amount comparisons. Smoke not live-tested. |
| LOW | website/README.md; website contact links; Prisma schema | Placeholder contact addresses and legacy phase1-placeholder model default remain. | OPEN cleanup: replace contacts before onboarding. Current quote creation explicitly stores current model versions; no placeholder pricing path found. |
| MEDIUM | Repository provenance | All project files untracked; no HEAD commit exists in this checkout. | OPEN: establish reviewed source/deployment revision and CI. Cannot compare deployed code or audit git history from this copy. |

No demonstrated CRITICAL authorization/payment-tampering defect was found. This is
not a claim that all severe defects have been excluded. Database and Redis secrets
were previously shared in conversation: rotate them before live use; no values are
reproduced here. No committed-secret finding is asserted without evidence.

## Environment audit

The complete per-variable purpose, local/test/production requirement, and secret
classification is in [environment-variables.md](environment-variables.md).
All 35 API variables in src/config/env.ts are represented in the API .env.example
and inventory. Their names and defaults match the consuming code; shape validation
does not verify that provider credentials or IDs are valid in the external account.

Actual local configuration: only PORT, NODE_ENV, DATABASE_URL, REDIS_URL are set.
DATABASE_URL and REDIS_URL connected successfully. NODE_ENV is development, not
evidence of a production deployment. No secret values were printed during inventory.

Required external inputs missing here:

- FX_API_KEY. FX_API_BASE_URL uses the documented provider default.
- BILLING_PROVIDER_SECRET_KEY, BILLING_WEBHOOK_SECRET, BILLING_PRICE_STARTER,
  BILLING_PRICE_GROWTH, BILLING_PRICE_BUSINESS. Use separate sandbox/test credentials
  to complete billing validation; only provision live credentials for actual rollout.
- HTTPS DASHBOARD_ORIGIN and BILLING_RETURN_URL; reverse-proxy same-origin routing.
- Deployed API/domain URL, SMOKE_BASE_URL, and safe SMOKE_TEST_API_KEY. Destination
  must be verified and execution authorized before transmitting any key.
- Actual registered webhook endpoint (/v1/billing/webhook), event subscriptions,
  subscription prices/currency/interval and billing portal settings in Stripe.
- LOCALPRICE_API_KEY and correct demo/example URLs for real external-client tests.
- Review NODE_ENV=production, trusted proxy boundary, CORS_ALLOWED_ORIGINS, TLS,
  API_DOCS_ENABLED, rate/cache/quote/idempotency/session/grace settings on the host.

All other API entries currently use validated defaults. A missing tuning override
is not itself a missing credential. Defaults still need operational review.
Sessions use random opaque tokens hashed in PostgreSQL; there is **no JWT/session
signing secret** to invent. The dashboard calls relative /v1 paths; no frontend
secret/environment value is required. No broad wildcard CORS was found.

SDK/demo/smoke consumer requirements, complementing the inventory:

| Variable | Local | Test | Production | Correct expectation |
|---|---|---|---|---|
| LOCALPRICE_API_KEY (secret) | Real TEST key for example/demo | Injected fixture or safe TEST key | Backend-only appropriate key | Yes; demo validates nonempty length, API authenticates |
| LOCALPRICE_BASE_URL | Node example URL | Stub/local | Explicit deployed API | Yes; never assume SDK default hostname is a verified deployment |
| LOCALPRICE_API_URL | Demo API URL, default localhost | Stub/local | Explicit deployed API | Yes, URL validation |
| LOCALPRICE_TIMEOUT_MS | Default 5000 ms | Default/injected | Reviewed default | Yes, bounded |
| ACMEAI_PORT | Default 4100 | Ephemeral test listener | Host port if demo deployed | Yes |
| SMOKE_BASE_URL | Explicit safe local URL | Explicit test environment | Explicit verified deployment | Yes, HTTPS except loopback |
| SMOKE_TEST_API_KEY (secret) | TEST only | TEST only | TEST only | Yes, lp_test_ prefix enforced |
| SMOKE_TIMEOUT_MS | Default 10000 ms | Default | Reviewed default | Yes, bounded |

## Pricing, billing, security, and onboarding observations

- Both modes default/override behavior, all five source currencies and six product
  categories are covered by deterministic tests. No runtime AI or hardcoded production
  FX rate found. INR identity is for seller costs, not an extra source market.
- Localized affordability/category/discount/retention/gross-margin/floor/ceiling/range
  rules are implemented; FX skips these and uses half-up monetary precision. Mode,
  FX details, model version, expiry, and immutable checkout amount are stored.
- Request > project > engine default precedence is tested. Project-level pricingMode
  is not a V1 setting; omitted request mode remains localized.
- Tampering passes in controlled tests: localized browser 14 does not replace stored
  1499; FX browser 14 does not replace stored 4300. AcmeAI rejects plan substitution.
  Demo checkout is intentionally a mock payment session, not a payment integration.
- Starter: $19 / 10,000; Growth: $49 / 50,000; Business: $149 / 250,000.
  Default overage $0.75 per started 1,000; Growth 63,400 = 13,400 excess = 14 units
  = $10.50. 50,000 / 50,001 / 50,999 / 51,000 / 51,001 produce 0 / 1 / 1 / 1 / 2 units.
- ApiUsageDaily tracks authenticated attempts; billing counts successful create/verify
  work. These are different documented metrics, not interchangeable invoice totals.
- Key hashing/randomness, password hashing, session/CSRF policy, ownership filters,
  key revocation, body cap, parameterized SQL, safe errors, and header redaction have
  automated/code evidence. Full browser/DB-backed tenant onboarding was not exercised.
- 187 non-generated workspace files enumerated for credential patterns. Matches were
  test fixtures and documentation placeholders. .env is ignored; no git tracked files
  or commit exists. This bounded regex scan is not a comprehensive secret-detection tool.
- Onboarding code does not require internal source imports or manual DB edits for its
  normal account/project/key/rules flow. Real subscription and production switching
  remain unverified. AcmeAI imports @localprice/node through a local file dependency;
  package build/dry-run succeeds, but registry publication and live customer integration
  were not proven.

## Release gate

1. Resolve durable idempotency and billing-usage consistency; add crash/failure/race regressions.
2. Resolve stale subscription/event ordering and renewal-boundary enforcement.
3. Review dependency advisories and rotate conversation-exposed infrastructure credentials.
4. Supply a verified test deployment and sandbox provider setup; rerun real both-mode
   pricing, dashboard onboarding, SDK/demo integration, billing lifecycle and webhooks.
5. Verify host HTTPS/CORS/proxy, shutdown/drain, restore procedure and reviewed deployment revision.
6. Deploy audited fixes and rerun the release checks. Do not treat the local passing
   suite or historical Phase 9 review as approval to issue LIVE keys.
