# cURL examples

Set variables once:

```bash
export LOCALPRICE_BASE_URL="https://www.localpriceapi.online"
export LOCALPRICE_API_KEY="lp_test_..."
export QUOTE_ID="quote_..."
```

Create a localized quote (the explicit mode may be omitted for backward compatibility):

```bash
curl -i -X POST "$LOCALPRICE_BASE_URL/v1/prices/quote" \
  -H "Authorization: Bearer $LOCALPRICE_API_KEY" \
  -H "Idempotency-Key: curl-quote-001" \
  -H "Content-Type: application/json" \
  -d '{"amount":40,"currency":"USD","targetMarket":"IN","productType":"saas","pricingMode":"localized"}'
```

Create a direct FX quote using a different idempotency key:

```bash
curl -i -X POST "$LOCALPRICE_BASE_URL/v1/prices/quote" \
  -H "Authorization: Bearer $LOCALPRICE_API_KEY" \
  -H "Idempotency-Key: curl-fx-001" \
  -H "Content-Type: application/json" \
  -d '{"amount":40,"currency":"USD","targetMarket":"IN","pricingMode":"fx"}'
```

Retrieve:

```bash
curl "$LOCALPRICE_BASE_URL/v1/prices/quotes/$QUOTE_ID" \
  -H "Authorization: Bearer $LOCALPRICE_API_KEY"
```

Verify:

```bash
curl -X POST "$LOCALPRICE_BASE_URL/v1/prices/quotes/$QUOTE_ID/verify" \
  -H "Authorization: Bearer $LOCALPRICE_API_KEY"
```

Health and readiness are public:

```bash
curl "$LOCALPRICE_BASE_URL/health"
curl "$LOCALPRICE_BASE_URL/ready"
```
