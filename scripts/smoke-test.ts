import 'dotenv/config';
import { z } from 'zod';
import { LocalPrice, generateIdempotencyKey } from '../packages/node/src/index.js';

const config = z.object({
  SMOKE_BASE_URL: z.url(),
  SMOKE_TEST_API_KEY: z.string().regex(/^lp_test_/, 'SMOKE_TEST_API_KEY must be a TEST key'),
  SMOKE_TIMEOUT_MS: z.coerce.number().int().min(500).max(30_000).default(10_000),
}).parse(process.env);

if (!config.SMOKE_BASE_URL.startsWith('https://') && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(config.SMOKE_BASE_URL)) {
  throw new Error('SMOKE_BASE_URL must use HTTPS unless it targets localhost');
}

const baseUrl = config.SMOKE_BASE_URL.replace(/\/$/, '');
const fetchStatus = async (path: string) => {
  const response = await fetch(`${baseUrl}${path}`, { signal: AbortSignal.timeout(config.SMOKE_TIMEOUT_MS) });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`${path} failed with HTTP ${response.status}`);
  return body;
};

const run = async () => {
  console.log('1/8 health', await fetchStatus('/health'));
  console.log('2/8 readiness', await fetchStatus('/ready'));
  const client = new LocalPrice({ apiKey: config.SMOKE_TEST_API_KEY, baseUrl, timeout: config.SMOKE_TIMEOUT_MS, maxRetries: 1 });
  const localized = await client.quotes.create({ amount: 49, currency: 'USD', targetMarket: 'IN', productType: 'saas', pricingMode: 'localized' }, { idempotencyKey: generateIdempotencyKey('smoke-localized') });
  console.log('3/8 localized quote created', { quoteId: localized.id, localizedCurrency: localized.localized.currency });
  const localizedRetrieved = await client.quotes.retrieve(localized.id);
  if (localizedRetrieved.localized.amount !== localized.localized.amount) throw new Error('Retrieved localized amount does not match creation');
  console.log('4/8 localized quote retrieved', { quoteId: localizedRetrieved.id });
  const localizedVerified = await client.quotes.verify(localized.id);
  if (localizedVerified.checkout.amount !== localized.localized.amount || localizedVerified.checkout.currency !== localized.localized.currency) throw new Error('Verified localized checkout value does not match displayed quote');
  console.log('5/8 localized quote verified', { quoteId: localizedVerified.quoteId, checkoutCurrency: localizedVerified.checkout.currency });

  const fx = await client.quotes.create({ amount: 49, currency: 'USD', targetMarket: 'IN', pricingMode: 'fx' }, { idempotencyKey: generateIdempotencyKey('smoke-fx') });
  console.log('6/8 FX quote created', { quoteId: fx.id, localizedCurrency: fx.localized.currency });
  const fxRetrieved = await client.quotes.retrieve(fx.id);
  if (fxRetrieved.localized.amount !== fx.localized.amount) throw new Error('Retrieved FX amount does not match creation');
  console.log('7/8 FX quote retrieved', { quoteId: fxRetrieved.id });
  const fxVerified = await client.quotes.verify(fx.id);
  if (fxVerified.checkout.amount !== fx.localized.amount || fxVerified.checkout.currency !== fx.localized.currency) throw new Error('Verified FX checkout value does not match displayed quote');
  console.log('8/8 FX quote verified', { quoteId: fxVerified.quoteId, checkoutCurrency: fxVerified.checkout.currency });
  console.log('LocalPrice smoke test passed. No secrets were printed.');
};

run().catch((error) => { console.error(error instanceof Error ? error.message : 'Smoke test failed'); process.exitCode = 1; });
