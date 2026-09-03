# AcmeAI — LocalPrice end-to-end demo

AcmeAI is a deliberately small fictional AI SaaS customer. It demonstrates the production integration architecture:

```text
Browser → AcmeAI backend → LocalPrice API → AcmeAI backend → Browser
```

The browser never receives the LocalPrice API key. INR prices are created by the real LocalPrice V1 engine through the official `@localprice/node` SDK.

## Run

Build the SDK and install this demo's isolated dependencies:

```powershell
npm run sdk:build
Set-Location examples/acme-ai
npm install
Copy-Item .env.example .env
```

Set a TEST key in the demo `.env`, start the main API from the repository root with `npm run dev`, then start AcmeAI:

```powershell
npm run dev
```

Open `http://localhost:4100`.

## Environment

- `LOCALPRICE_API_KEY`: secret TEST API key, backend only.
- `LOCALPRICE_API_URL`: LocalPrice server, normally `http://localhost:3000` locally.
- `LOCALPRICE_TIMEOUT_MS`: SDK request timeout.
- `ACMEAI_PORT`: demo HTTP port.

## Quote and checkout flow

`GET /api/prices` creates one LocalPrice quote for each USD plan. The browser receives display-safe prices and public quote IDs. On `POST /api/checkout`, the backend accepts only `planId` and `quoteId`, retrieves the quote to prevent cross-plan quote substitution, verifies it with LocalPrice, and constructs a clearly labelled mock payment payload from the verified amount.

Extra browser fields such as `amount: 14` are stripped and ignored. The frontend never has authority over the payment amount. To test this directly, send a valid plan/quote pair plus `amount: 14`; the response still contains LocalPrice's stored INR amount. A quote for another plan returns `QUOTE_PLAN_MISMATCH`.

Expired quotes produce a friendly refresh message. Authentication, timeout, rate-limit, network, and LocalPrice dependency errors are mapped to safe customer-facing responses. No real payment is processed.
