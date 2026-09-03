# Deploying the LocalPrice API to Vercel

This deployment configuration publishes the LocalPrice **API** as a Vercel
serverless function. It preserves the Express application and routes every
request to it. Local development remains unchanged: `npm run dev` still starts
`src/server.ts` and listens on your configured port.

The Vercel entry point is [`api/index.ts`](../../api/index.ts). It exports the
Express application without calling `listen()`. [`vercel.json`](../../vercel.json)
rewrites public API paths such as `/health`, `/ready`, and `/v1/prices/quote`
to that handler.

## Before importing into Vercel

1. Commit and push this repository to a private GitHub repository.
2. In Vercel, select **Add New → Project**, import that GitHub repository, and
   leave the framework preset as **Other**.
3. Add the environment variables below for **Production**. Add the same values
   to Preview only if you intentionally want Preview deployments to call the
   live database and Redis instance.
4. Deploy and verify the production URL using the smoke checks below.

Vercel automatically runs `npm install` and recognizes `api/index.ts` as a
Node.js serverless function. No build-command override is required for the API.

## Required production environment variables

Set these in **Project Settings → Environment Variables**. Copy the values from
your local `.env`; do not commit that file.

| Variable | Production value |
| --- | --- |
| `DATABASE_URL` | Neon PostgreSQL connection string |
| `REDIS_URL` | TLS Redis connection string beginning with `rediss://` |
| `NODE_ENV` | `production` |
| `DASHBOARD_ORIGIN` | Exact HTTPS origin where the dashboard is hosted |

Also set the operational values from `.env` that you want to control explicitly:
`CORS_ALLOWED_ORIGINS`, `TRUST_PROXY=true`, `API_DOCS_ENABLED=false`, FX cache
and timeout settings, rate-limit settings, quote/idempotency TTLs, dashboard
session settings, and `EARLY_ACCESS_MONTHLY_REQUEST_LIMIT`.

`FX_API_BASE_URL` is optional and defaults to `https://api.frankfurter.dev`.
There is no FX API key.

Do not set `PORT`; Vercel supplies the request runtime rather than a listening
port.

## Important scope

This configuration deploys the API only. The React dashboard in `dashboard/`
is a separate Vite application and should be deployed as its own project (or
to another static host). Once it has a final HTTPS URL, use that exact URL as
`DASHBOARD_ORIGIN` and, if needed, include it in `CORS_ALLOWED_ORIGINS`.

## Production smoke checks

Replace `API_URL` with the production Vercel URL:

```powershell
Invoke-WebRequest https://API_URL/health
Invoke-WebRequest https://API_URL/ready
```

Expected results are HTTP 200 with `{ "status": "ok" }` and HTTP 200 with
`{ "status": "ready" }`. Then use an approved TEST key to create and retrieve
a quote, confirming the access and quota controls behave as expected.
