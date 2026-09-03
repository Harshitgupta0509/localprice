# Client integration architecture

```mermaid
flowchart TD
  A[Global SaaS backend] -->|Base price: 49 USD| B[LocalPrice API]
  B -->|Localized INR quote + quoteId| A
  A -->|Display safe quote| C[Indian customer]
  C -->|Buy with quoteId| A
  A -->|Verify quoteId| B
  B -->|Trusted 1499 INR| A
  A -->|Create session with verified amount| D[Client payment provider]
```

The browser may carry the public quote ID but is never trusted to choose the checkout amount. The client's server holds its LocalPrice API key and its payment-provider credential.

```text
Global SaaS → LocalPrice → localized INR quote → Indian customer
      ↑                                               ↓
      └──── payment provider ← verified quote ← Buy ─┘
```
