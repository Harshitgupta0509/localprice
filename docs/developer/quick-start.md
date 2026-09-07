# Quick Start

## 1. Request access and create a TEST key

Early access is currently available to selected early users while we are validating the pricing engine.

Request Early Access → organization starts `PENDING` → operator approves → create a project → generate a TEST API key. Random signups do not receive active API access immediately. Copy the key when it is created—the complete secret is shown once.

Store it only on your backend:

```bash
export LOCALPRICE_API_KEY="lp_test_..."
export LOCALPRICE_BASE_URL="https://www.localpriceapi.online"
```

## 2. Create a quote

Choose `localized` for an India-optimized recommendation, or `fx` for direct market-rate conversion. Omitting `pricingMode` remains equivalent to `localized`.

```bash
curl --request POST "$LOCALPRICE_BASE_URL/v1/prices/quote" \
  --header "Authorization: Bearer $LOCALPRICE_API_KEY" \
  --header "Idempotency-Key: quote-123" \
  --header "Content-Type: application/json" \
  --data '{
    "amount": 40,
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
curl --request POST "$LOCALPRICE_BASE_URL/v1/prices/quote" \
  --header "Authorization: Bearer $LOCALPRICE_API_KEY" \
  --header "Idempotency-Key: fx-quote-123" \
  --header "Content-Type: application/json" \
  --data '{"amount":40,"currency":"USD","targetMarket":"IN","pricingMode":"fx"}'
```

Its `localizedAmount` is `amount × current FX rate`, rounded half-up to two decimals. Adjustment factors, seller constraints, psychological price points, and recommendation ranges are not applied.

Money is returned as decimal strings to avoid floating-point loss.

## 3. Verify before checkout

```bash
curl --request POST \
  "$LOCALPRICE_BASE_URL/v1/prices/quotes/quote_kN0cRjTQY0wJ8A6wE5b5FDzQ/verify" \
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

Use `checkout.amount` and `checkout.currency` from this server-to-server verification response when creating payment checkout with Stripe, Razorpay, PayPal, or another provider. LocalPrice does not process the customer's payment or control the payment provider.
