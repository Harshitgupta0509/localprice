import { FrankfurterProvider } from '../src/services/fx/frankfurter.provider.js';

// Explicit operator verification only. It is intentionally not part of npm test.
const currencies = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'SGD', 'JPY', 'KRW', 'AED'] as const;
const provider = new FrankfurterProvider();

const main = async (): Promise<void> => {
  const rates = await Promise.all(currencies.map(async (sourceCurrency) => {
    const result = await provider.getRate(sourceCurrency, 'INR');
    if (!result.rate.isPositive()) throw new Error(`${sourceCurrency}/INR was not positive`);
    return { sourceCurrency, targetCurrency: result.targetCurrency, rate: result.rate.toString(), asOf: result.asOf?.toISOString() ?? null, provider: result.provider };
  }));
  process.stdout.write(`${JSON.stringify({ provider: 'frankfurter', rates }, null, 2)}\n`);
};

main().catch((error: unknown) => {
  process.stderr.write(`Frankfurter verification failed: ${error instanceof Error ? error.message : 'Unknown error'}\n`);
  process.exitCode = 1;
});
