# Controlled Early Access deployment checklist

This checklist is for a deliberate production deployment. It does not authorize
automatic key distribution or a production migration without a verified backup.

## Before deploy

- [ ] Rotate the Neon/PostgreSQL credential and Redis credential previously shared
  outside the secret manager. Treat them as compromised until rotated.
- [ ] Confirm no secret is in source control, CI logs, tickets, screenshots, or
  dashboard/browser code. Keep only `.env`/host secret-manager values.
- [ ] In Neon, verify automated backups/PITR are enabled and create a named
  pre-deployment restore point or branch. Record its timestamp and verify that it
  appears in Neon before continuing. This repository cannot safely create that
  backup on an operator's behalf.
- [ ] Practice or confirm the Neon restore/branch recovery procedure. If a
  migration fails, stop traffic, restore/branch from the named point, and deploy
  application code compatible with the restored schema; do not attempt ad-hoc SQL
  rollback on production data.
- [ ] Set `NODE_ENV=production`, `DATABASE_URL`, `REDIS_URL` using `rediss://`,
  and an HTTPS `DASHBOARD_ORIGIN`. `FX_API_BASE_URL` may be omitted to use
  `https://api.frankfurter.dev`; no FX API key is needed.
- [ ] Set `CORS_ALLOWED_ORIGINS` only to additional exact HTTPS origins. Never
  use `*` with dashboard credentials. Set `TRUST_PROXY=true` only when the
  deployment proxy is trusted and supplies correct forwarded headers.
- [ ] Review `20260902190000_early_access`: it is additive but makes every
  existing organization logically `PENDING`. Prepare the selected organization
  IDs, finite quota values, and approval sequence before traffic is enabled.
- [ ] Formally accept or remediate the current Prisma/deepmerge-ts advisory.

## Deploy

- [ ] Deploy the API and dashboard artifacts behind HTTPS. Route `/v1`, `/health`,
  `/ready`, and `/docs` to the API; serve dashboard routes on the same origin.
- [ ] With the verified backup in place, run `npx prisma migrate deploy` once.
  Do not use `migrate dev`, `db push`, or `reset` in production.
- [ ] Start the API and confirm `GET /health` returns process liveness and
  `GET /ready` returns ready only after PostgreSQL and Redis respond. Readiness
  does not call Frankfurter.
- [ ] Configure health/readiness, 5xx/429, Redis, database saturation, FX failure,
  and storage-growth alerts. Confirm structured logs redact secrets and cookies.

## After deploy: controlled smoke test

- [ ] Sign up a dedicated smoke-test organization. Confirm it is `PENDING` and
  cannot create or use an API key.
- [ ] On trusted operator infrastructure, list it and approve it:

  ```bash
  npm run admin -- organizations
  npm run admin -- approve ORGANIZATION_UUID
  npm run admin -- quota ORGANIZATION_UUID 10000
  ```

- [ ] Create only a TEST key, store it in the deployment secret manager, then run:

  ```bash
  SMOKE_BASE_URL=https://API_HOST SMOKE_TEST_API_KEY=lp_test_REPLACE_ME npm run smoke
  ```

- [ ] Confirm FX and localized quote creation, retrieval, verification, usage and
  analytics visibility. Confirm the verified checkout amount equals the stored quote.
- [ ] Revoke the TEST key and confirm it is rejected. Do not issue LIVE keys during
  this smoke test.
- [ ] Run `npm run verify:fx:frankfurter` from the deployed environment if egress
  policy differs from local development.

## Ongoing operations

- [ ] Review quotas, access audit records, API errors, cache/provider events and
  feedback before approving more organizations.
- [ ] Enforce the documented retention policy manually: raw logs 14 days, HTTP
  aggregates/ledger/quota periods 13 months, feedback 12 months. Automatic purge
  is deferred. Preserve quote/idempotency recovery semantics before any deletion.
- [ ] Monitor growth of `Quote`, `IdempotencyRecord`, `BusinessOperation`,
  `RequestMetricDaily`, `QuotaPeriod`, `Feedback`, and `AccessAudit` using their
  existing time/scope indexes.
