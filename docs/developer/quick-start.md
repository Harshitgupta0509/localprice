# Quick Start

## 1. Create a TEST key

New organizations start PENDING. Request approval from the LocalPrice operator first. Once APPROVED, sign in to the dashboard, create a project, open **API Keys**, and create a TEST key. Copy it immediately—the complete secret is shown once.

Store it only on your backend:

```bash
export LOCALPRICE_API_KEY="lp_test_..."
```

## 2. Create a quote

Choose `localized` for an India-optimized recommendation, or `fx` for direct market-rate conversion. Omitting `pricingMode` remains equivalent to `localized`.

```bash
curl --request POST http://localhost:3000/v1/prices/quote \
  --header "Authorization: Bearer $LOCALPRICE_API_KEY" \
  --header "Idempotency-Key: quote-123" \
  --header "Content-Type: application/json" \
  --data '{
    "amount": 49,
    "currency": "USD",
    "targetMarket": "IN",
    "productType": "saas",
    "pricingMode": "localized"
  }'
```

Example response:

```json
{
  "data": {
    "quoteId": "quote_kN0cRjTQY0wJ8A6wE5b5FDzQ",
    "status": "ACTIVE",
    "mode": "TEST",
    "pricingMode": "localized",
    "sourceAmount": "49.0000",
    "sourceCurrency": "USD",
    "localizedAmount": "1499.00",
    "localizedCurrency": "INR",
    "targetMarket": "IN",
    "productType": "saas",
    "pricingModelVersion": "v1",
    "recommendation": {
      "amount": "1499.00",
      "currency": "INR",
      "range": { "min": "1299.00", "max": "1699.00" }
    },
    "createdAt": "2026-08-31T12:00:00.000Z",
    "expiresAt": "2026-08-31T12:30:00.000Z"
  }
}
```

Direct FX conversion does not require `productType`:

```bash
curl --request POST http://localhost:3000/v1/prices/quote \
  --header "Authorization: Bearer $LOCALPRICE_API_KEY" \
  --header "Idempotency-Key: fx-quote-123" \
  --header "Content-Type: application/json" \
  --data '{"amount":49,"currency":"USD","targetMarket":"IN","pricingMode":"fx"}'
```

Its `localizedAmount` is `amount × current FX rate`, rounded half-up to two decimals. Adjustment factors, seller constraints, psychological price points, and recommendation ranges are not applied.

Money is returned as decimal strings to avoid floating-point loss.

## 3. Verify before checkout

```bash
curl --request POST \
  http://localhost:3000/v1/prices/quotes/quote_kN0cRjTQY0wJ8A6wE5b5FDzQ/verify \
  --header "Authorization: Bearer $LOCALPRICE_API_KEY"
```

```json
{
  "data": {
    "valid": true,
    "quoteId": "quote_kN0cRjTQY0wJ8A6wE5b5FDzQ",
    "status": "ACTIVE",
    "pricingMode": "localized",
    "checkout": { "amount": "1499.00", "currency": "INR" },
    "expiresAt": "2026-08-31T12:30:00.000Z"
  }
}
```

Use `checkout.amount` and `checkout.currency` from this server-to-server verification response when creating payment checkout.
