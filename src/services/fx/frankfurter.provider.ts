import { Decimal } from 'decimal.js';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { logger } from '../../lib/logger.js';
import { FxProviderError } from './fx.errors.js';
import type { FxProvider, FxRate } from './fx-provider.js';

// Frankfurter v2 GET /v2/rate/{base}/{quote} returns one rate object.
const rateResponseSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  base: z.string().length(3),
  quote: z.string().length(3),
  rate: z.number().finite().positive(),
});

const delay = (milliseconds: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

export class FrankfurterProvider implements FxProvider {
  readonly name = 'frankfurter';

  private async requestRate(
    sourceCurrency: FxRate['sourceCurrency'],
    targetCurrency: 'INR',
  ): Promise<FxRate> {
    const baseUrl = env.FX_API_BASE_URL.replace(/\/$/, '');
    const url = `${baseUrl}/v2/rate/${encodeURIComponent(sourceCurrency)}/${targetCurrency}`;

    try {
      const response = await fetch(url, {
        method: 'GET',
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(env.FX_REQUEST_TIMEOUT_MS),
      });
      if (!response.ok) {
        throw new FxProviderError(
          response.status === 429 || response.status >= 500 ? 'FX_PROVIDER_UNAVAILABLE' : 'FX_PROVIDER_ERROR',
          'Frankfurter returned an unsuccessful response',
          response.status === 429 || response.status >= 500,
        );
      }

      const parsed = rateResponseSchema.safeParse(await response.json());
      if (!parsed.success || parsed.data.base !== sourceCurrency || parsed.data.quote !== targetCurrency) {
        throw new FxProviderError('FX_PROVIDER_INVALID_RESPONSE', 'Frankfurter returned malformed rate data');
      }

      return {
        sourceCurrency,
        targetCurrency,
        rate: new Decimal(parsed.data.rate.toString()),
        provider: this.name,
        asOf: new Date(`${parsed.data.date}T00:00:00.000Z`),
      };
    } catch (error) {
      if (error instanceof FxProviderError) throw error;
      if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
        throw new FxProviderError('FX_PROVIDER_TIMEOUT', 'Frankfurter request timed out', true);
      }
      throw new FxProviderError('FX_PROVIDER_UNAVAILABLE', 'Unable to retrieve a current FX rate', true);
    }
  }

  async getRate(sourceCurrency: FxRate['sourceCurrency'], targetCurrency: 'INR'): Promise<FxRate> {
    if (sourceCurrency === targetCurrency) {
      return { sourceCurrency, targetCurrency, rate: new Decimal(1), provider: 'identity', asOf: null };
    }
    for (let attempt = 0; attempt <= env.FX_RETRY_COUNT; attempt += 1) {
      try {
        return await this.requestRate(sourceCurrency, targetCurrency);
      } catch (error) {
        if (!(error instanceof FxProviderError) || !error.retryable || attempt === env.FX_RETRY_COUNT) throw error;
        logger.warn({ sourceCurrency, targetCurrency, attempt: attempt + 1, errorCode: error.code }, 'Retrying transient Frankfurter failure');
        await delay(env.FX_RETRY_BASE_DELAY_MS * 2 ** attempt);
      }
    }
    throw new FxProviderError('FX_PROVIDER_UNAVAILABLE', 'Unable to retrieve a current FX rate');
  }
}

export const frankfurterProvider = new FrankfurterProvider();
