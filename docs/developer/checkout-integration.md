# Secure checkout integration

```text
Foreign product price
  → client backend creates a LocalPrice quote
  → frontend displays the returned INR recommendation
  → customer clicks Buy
  → client backend sends quoteId to LocalPrice verification
  → client backend creates payment checkout using verified INR values
```

The browser must never decide the checkout amount. It can carry `quoteId`, but the client's backend must verify that ID and use only:

```ts
verified.checkout.amount
verified.checkout.currency
```

Do not accept an INR amount posted by the frontend, even if it matches what was previously displayed. Browser state, query strings, and hidden inputs can be modified.

If verification returns `QUOTE_EXPIRED`, create a new quote and let the user confirm the current recommendation. Do not silently use an old amount.

LocalPrice does not process, hold, or transfer payments. Your trusted backend passes the verified amount to its chosen payment provider.
