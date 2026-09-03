# LocalPrice product overview

## Positioning

**Regional pricing infrastructure for companies selling to India.**

Straight currency conversion can produce unattractive prices for Indian customers. LocalPrice turns a global price into a controlled INR recommendation using current FX, India affordability logic, product category, seller-defined constraints, and local pricing conventions.

```text
$49/month → LocalPrice → ₹1,499/month
```

Use the same verified INR quote at checkout.

## Problem, solution, integration

- **Problem:** direct FX conversion ignores purchasing context and commercial constraints.
- **Solution:** deterministic, explainable India-specific recommendations with seller-safe floors and ceilings.
- **Integration:** REST API or official Node.js SDK from the seller's backend.
- **Checkout:** a short-lived stored quote ensures the displayed price can be verified server-side before creating a payment session.

LocalPrice does not claim guaranteed conversion improvement and never processes the seller's customer payments.

## Early Access

Early access is currently available to selected early users while we are validating the pricing engine.

No subscription payment is required during Early Access. All organizations begin
PENDING and require explicit operator approval before creating or using API keys.
Organization and project quotas default to 10,000 successful business operations
per UTC calendar month, with operator-configured overrides. TEST and LIVE share
these quotas. No automatic overage or unlimited access is offered.

## Demo conversation

1. Show AcmeAI's `$49` global Pro plan becoming a live LocalPrice INR quote.
2. Point out the public `quoteId`, never a browser-authoritative amount.
3. Click Buy and show displayed, verified, and mock payment amounts matching.
4. Run the tampering acceptance test to show `amount: 14` is ignored.
5. Show the LocalPrice dashboard: project rules, quote history, Early Access quota, usage analytics, feedback, and TEST/LIVE keys.

CTA: **Request a technical demo** or **Read the integration guide**.
