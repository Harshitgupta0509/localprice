import { Decimal } from 'decimal.js';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { ensureRedisConnected } from '../../lib/redis.js';
import { logger } from '../../lib/logger.js';
import { frankfurterProvider } from './frankfurter.provider.js';
import type { FxProvider, FxRate } from './fx-provider.js';

const cachedRateSchema = z.object({
  rate: z.string().refine((value) => {
    try {
      return new Decimal(value).isPositive();
    } catch {
      return false;
    }
  }),
  provider: z.string().min(1),
  asOf: z.string().datetime().nullable(),
});

export type FxCache = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  delete(key: string): Promise<void>;
};

const redisFxCache: FxCache = {
  async get(key) {
    const client = await ensureRedisConnected();
    return client.get(key);
  },
  async set(key, value, ttlSeconds) {
    const client = await ensureRedisConnected();
    await client.set(key, value, { EX: ttlSeconds });
  },
  async delete(key) {
    const client = await ensureRedisConnected();
    await client.del(key);
  },
};

export const fxCacheKey = (sourceCurrency: string, targetCurrency: string): string =>
  `fx:${sourceCurrency}:${targetCurrency}`;

export class CachedFxProvider implements FxProvider {
  constructor(
    private readonly upstream: FxProvider,
    private readonly cache: FxCache = redisFxCache,
    private readonly ttlSeconds = env.FX_CACHE_TTL_SECONDS,
  ) {}

  async getRate(sourceCurrency: FxRate['sourceCurrency'], targetCurrency: 'INR'): Promise<FxRate> {
    if (sourceCurrency === targetCurrency) return this.upstream.getRate(sourceCurrency, targetCurrency);
    const key = fxCacheKey(sourceCurrency, targetCurrency);

    try {
      const cached = await this.cache.get(key);
      if (cached) {
        const parsedJson: unknown = JSON.parse(cached);
        const parsed = cachedRateSchema.safeParse(parsedJson);
        if (parsed.success) {
          logger.info({ metric: 'fx_cache_hit', sourceCurrency }, 'FX cache hit');
          return {
            sourceCurrency,
            targetCurrency,
            rate: new Decimal(parsed.data.rate),
            provider: parsed.data.provider,
            asOf: parsed.data.asOf ? new Date(parsed.data.asOf) : null,
          };
        }
        await this.cache.delete(key).catch(() => undefined);
        logger.warn({ sourceCurrency, targetCurrency }, 'Discarded invalid cached FX rate');
      }
    } catch (error) {
      logger.warn({ err: error, sourceCurrency, targetCurrency }, 'Redis FX cache read unavailable; using provider');
    }

    logger.info({ metric: 'fx_cache_miss', sourceCurrency }, 'FX cache miss');
    logger.info({ metric: 'fx_provider_call', sourceCurrency }, 'FX provider call');
    const rate = await this.upstream.getRate(sourceCurrency, targetCurrency).catch(error => {
      logger.warn({ metric: 'fx_provider_failure', sourceCurrency }, 'FX provider failed');
      throw error;
    });
    const cacheValue = JSON.stringify({
      rate: rate.rate.toString(),
      provider: rate.provider,
      asOf: rate.asOf?.toISOString() ?? null,
    });
    try {
      await this.cache.set(key, cacheValue, this.ttlSeconds);
    } catch (error) {
      logger.warn({ err: error, sourceCurrency, targetCurrency }, 'Redis FX cache write unavailable');
    }
    return rate;
  }
}

export const fxProvider = new CachedFxProvider(frankfurterProvider);
