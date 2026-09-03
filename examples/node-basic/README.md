# LocalPrice Node basic example

This server-side example creates, retrieves, and verifies a TEST quote.

```powershell
cd examples/node-basic
Copy-Item .env.example .env
npm install
npm start
```

Set a dashboard-created TEST key in `.env`. Build `packages/node` first when working from this repository:

```powershell
npm run sdk:build
```

The final values printed from `verified.checkout` are the trusted INR values a backend should pass to its payment provider. No payment provider integration is included.
