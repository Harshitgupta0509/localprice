# Seller constraints and project pricing rules

LocalPrice has two pricing modes:

- `localized` (default): FX baseline → India affordability → product category → seller constraints → floor/ceiling → psychological INR rounding → range.
- `fx`: source amount × current FX rate → deterministic two-decimal INR rounding. No regional optimization or recommendation range is applied.

`productType` is required for localized mode unless supplied by project defaults. It is optional metadata for FX mode. `sellerConstraints` are localized-only; an FX request containing them returns `400 CONSTRAINT_NOT_SUPPORTED_FOR_FX_MODE` so constraints are never silently ignored.

Pass optional request-specific seller constraints inside `sellerConstraints`:

```json
{
  "amount": 49,
  "currency": "USD",
  "targetMarket": "IN",
  "productType": "saas",
  "pricingMode": "localized",
  "sellerConstraints": {
    "maximumRegionalDiscountPercent": 70,
    "minimumRevenueRetentionPercent": 30,
    "minimumLocalizedPriceINR": 1299,
    "maximumLocalizedPriceINR": 2999
  }
}
```

Additional gross-margin fields are `sellerCostAmount`, `sellerCostCurrency`, and `minimumGrossMarginPercent`; all three must be supplied together.

Percent values use 0–100, not 0–1. A minimum above a maximum is invalid. Runtime constraints that produce a floor above the direct-FX or explicit ceiling return `422 CONSTRAINT_CONFLICT` rather than being ignored.

Project defaults can be configured in the dashboard. Precedence is applied per field:

```text
request value > project default > global LocalPrice default
```

For example, a request-level minimum INR price replaces the project minimum while retaining its maximum. The stored quote records the effective constraints used.
