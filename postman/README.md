# LocalPrice Postman collection

Import both JSON files into Postman, select **LocalPrice Local TEST**, and replace `apiKey` with a dashboard-created `lp_test_...` key.

Run in this order:

1. Health
2. Readiness
3. Create localized quote
4. Retrieve quote
5. Verify quote for checkout
6. Change `idempotencyKey`, then create FX quote
7. Retrieve and verify the FX quote using the newly saved `quoteId`

Both create requests save `quoteId` as a collection variable. Localized uses `productType` and may use seller constraints. FX sets `pricingMode` to `fx`, omits `productType`, and must not include seller constraints. Change `idempotencyKey` before every genuinely new quote operation. Never export an environment after placing a real key in it.
