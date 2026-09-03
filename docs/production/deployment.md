# LocalPrice V1 deployment guide

LocalPrice is vendor-neutral. A production deployment needs Node.js 20+, PostgreSQL, Redis, an FX provider, an HTTPS domain, and a static host or reverse-proxy path for the dashboard.

## Recommended topology

```text
HTTPS load balancer / reverse proxy
  ├─ /v1, /health, /ready, /docs → LocalPrice Node API
  └─ / → dashboard static build

LocalPrice API → PostgreSQL (pooled TLS connection)
               → Redis (TLS)
               → FX provider (HTTPS)
```

Run at least two API instances for availability. PostgreSQL and Redis provide shared state, so API processes remain disposable.

## Deploy

1. Provision separate production PostgreSQL and Redis databases. Enable automated database backups and point-in-time recovery where available.
2. Confirm the production network can reach Frankfurter. No FX API credentials are required.
4. Configure every production variable in [environment-variables.md](environment-variables.md) through the host's secret/configuration system.
5. Install and build:

   ```bash
   npm ci
   npm run prisma:generate
   npm run build
   npm run dashboard:build
   npm run sdk:build
   ```

6. Review pending migration SQL and take a backup before any migration that changes existing data. Apply committed migrations once per release:

   ```bash
   npx prisma migrate deploy
   ```

7. Start the API:

   ```bash
   npm start
   ```

8. Serve `dist-dashboard/` behind HTTPS with `/v1` and `/docs` routed to the API. The dashboard intentionally uses same-origin relative API paths.
9. Configure the platform liveness probe as `GET /health` and readiness probe as `GET /ready`. Remove an instance from traffic whenever readiness returns `503`.
11. Create an organization/project, explicitly approve the organization using the operator CLI, and create a TEST key, then run the smoke test before creating LIVE client keys.

## Release and rollback

- Deploy backward-compatible application code before destructive schema changes.
- Prisma migrations are append-only release artifacts. Never run `migrate dev`, `db push`, or reset commands in production.
- Roll back application code only when it remains compatible with the migrated schema. Restore database backups only through an explicit incident procedure.
- Send `SIGTERM` during deployment. LocalPrice stops accepting HTTP traffic before disconnecting PostgreSQL and Redis.

## Smoke test

```bash
SMOKE_BASE_URL=https://api.example.com \
SMOKE_TEST_API_KEY=lp_test_REPLACE_ME \
npm run smoke
```

The script requires a TEST key, checks health/readiness, and creates, retrieves, and verifies one localized and one FX test quote. It never prints the key.
