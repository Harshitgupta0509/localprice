# First-client onboarding checklist

1. Create the customer's LocalPrice dashboard account and organization.
2. Create one project per independently configured product/application.
3. Configure product type, seller floors/ceilings, discount, retention, or margin rules.
4. Generate a TEST API key and store it in the customer's backend secret manager.
5. Install `@localprice/node` or call the documented REST API from their backend.
6. Create quotes for pricing pages and retain the public `quoteId`.
7. Display the returned INR recommendation without recomputing it in the browser.
8. At checkout, send the `quoteId` to the customer's backend and call LocalPrice verification. Never accept a trusted amount from the browser.
9. Test valid, tampered, expired, unavailable, and rate-limited behavior in TEST mode.
10. Ask the LocalPrice administrator to approve Early Access and confirm explicit organization/project monthly quotas.
11. Generate a LIVE key. Keep TEST and LIVE keys in separate secret configuration.
12. Switch only the production backend to LIVE, run one controlled purchase-path test, then monitor usage, quota, errors, readiness, and quote history.

Before launch, confirm the customer's backend maps `requestId`, `quoteId`, and safe error codes into its observability system without logging its API key.
