import { LocalPrice, generateIdempotencyKey } from '@localprice/node';

if (!process.env.LOCALPRICE_API_KEY) {
  throw new Error('Set LOCALPRICE_API_KEY in .env before running this example');
}

const localprice = new LocalPrice({
  apiKey: process.env.LOCALPRICE_API_KEY,
  baseUrl: process.env.LOCALPRICE_BASE_URL ?? 'https://api.localprice.dev',
  timeout: 10_000,
});

const quote = await localprice.quotes.create({
  amount: 49,
  currency: 'USD',
  targetMarket: 'IN',
  productType: 'saas',
}, {
  idempotencyKey: generateIdempotencyKey('node-basic'),
});

console.log(`Recommended price: ${quote.localized.amount} ${quote.localized.currency}`);
console.log(`Quote ID: ${quote.id}`);

const stored = await localprice.quotes.retrieve(quote.id);
console.log(`Stored quote status: ${stored.status}`);

const verified = await localprice.quotes.verify(quote.id);
console.log(`Checkout-safe amount: ${verified.checkout.amount} ${verified.checkout.currency}`);

// Pass verified.checkout.amount and verified.checkout.currency from your backend
// to your payment provider. Never use an amount submitted by the browser.
