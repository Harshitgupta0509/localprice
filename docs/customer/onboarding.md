# First-client onboarding checklist

1. Request Early Access by creating a LocalPrice dashboard account and organization. The organization starts `PENDING`.
2. Wait for explicit approval from the LocalPrice operator; random signups cannot create active API access.
3. After approval, create one project per independently configured product/application.
4. Configure product type, seller floors/ceilings, discount, retention, or margin rules.
5. Generate a project-scoped TEST API key and store it in the customer's backend secret manager.
6. Run `npm install @localprice/node` or call the documented REST API from the backend.
7. Create quotes for pricing pages and retain the public `quoteId`.
8. Display the returned INR recommendation without recomputing it in the browser.
9. At checkout, send the `quoteId` to the customer's backend and call LocalPrice verification. Never accept a trusted amount from the browser.
10. Test valid, tampered, expired, unavailable, quota-exceeded, and rate-limited behavior in TEST mode.
11. Generate a separate project-scoped LIVE key when ready. Keep TEST and LIVE keys in separate server-side secret configuration.
12. Switch only the production backend to LIVE, run one controlled purchase-path test, then monitor usage, quota, errors, readiness, and quote history.

Before launch, confirm the customer's backend maps `requestId`, `quoteId`, and safe error codes into its observability system without logging its API key.
