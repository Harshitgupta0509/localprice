import { Decimal } from 'decimal.js';
import { describe, expect, it, vi } from 'vitest';
import { CachedFxProvider, fxCacheKey } from '../src/services/fx/cached-fx.provider.js';
import type { FxCache } from '../src/services/fx/cached-fx.provider.js';
import { FxProviderError } from '../src/services/fx/fx.errors.js';
import type { FxProvider } from '../src/services/fx/fx-provider.js';

const rate = {
  sourceCurrency: 'USD' as const,
  targetCurrency: 'INR' as const,
  rate: new Decimal('87.75'),
  provider: 'mock-provider',
  asOf: new Date('2026-08-31T00:00:00.000Z'),
};

const createCache = (initial: string | null = null) => {
  let value = initial;
  const cache: FxCache = {
    get: vi.fn(async () => value),
    set: vi.fn(async (_key, next) => { value = next; }),
    delete: vi.fn(async () => { value = null; }),
  };
  return cache;
};

describe('Redis FX cache', () => {
  it('uses fx:<source>:<target> cache keys', () => {
    expect(fxCacheKey('USD', 'INR')).toBe('fx:USD:INR');
  });

  it('returns a valid cache hit without calling the provider', async () => {
    const cache = createCache(JSON.stringify({
      rate: '87.75',
      provider: 'cached-provider',
      asOf: '2026-08-31T00:00:00.000Z',
    }));
    const upstream: FxProvider = { getRate: vi.fn() };
    const result = await new CachedFxProvider(upstream, cache, 3600).getRate('USD', 'INR');
    expect(result.rate.toFixed(2)).toBe('87.75');
    expect(result.provider).toBe('cached-provider');
    expect(upstream.getRate).not.toHaveBeenCalled();
  });

  it('calls the provider on a cache miss and stores the validated result with TTL', async () => {
    const cache = createCache();
    const upstream: FxProvider = { getRate: vi.fn().mockResolvedValue(rate) };
    const result = await new CachedFxProvider(upstream, cache, 3600).getRate('USD', 'INR');
    expect(result).toBe(rate);
    expect(upstream.getRate).toHaveBeenCalledOnce();
    expect(cache.set).toHaveBeenCalledWith('fx:USD:INR', expect.any(String), 3600);
  });

  it('falls back to the provider when Redis reads fail', async () => {
    const cache = createCache();
    vi.mocked(cache.get).mockRejectedValueOnce(new Error('redis unavailable'));
    const upstream: FxProvider = { getRate: vi.fn().mockResolvedValue(rate) };
    expect(await new CachedFxProvider(upstream, cache).getRate('USD', 'INR')).toBe(rate);
  });

  it('still returns the provider rate when Redis writes fail', async () => {
    const cache = createCache();
    vi.mocked(cache.set).mockRejectedValueOnce(new Error('redis unavailable'));
    const upstream: FxProvider = { getRate: vi.fn().mockResolvedValue(rate) };
    expect(await new CachedFxProvider(upstream, cache).getRate('USD', 'INR')).toBe(rate);
  });

  it('uses a valid cached rate when the provider would be unavailable', async () => {
    const cache = createCache(JSON.stringify({ rate: '87.75', provider: 'cached', asOf: null }));
    const upstream: FxProvider = {
      getRate: vi.fn().mockRejectedValue(new FxProviderError('FX_PROVIDER_UNAVAILABLE', 'unavailable')),
    };
    const result = await new CachedFxProvider(upstream, cache).getRate('USD', 'INR');
    expect(result.rate.toFixed(2)).toBe('87.75');
    expect(upstream.getRate).not.toHaveBeenCalled();
  });

  it('returns a controlled provider error when both cache and provider are unavailable', async () => {
    const cache = createCache();
    vi.mocked(cache.get).mockRejectedValueOnce(new Error('redis unavailable'));
    const upstream: FxProvider = {
      getRate: vi.fn().mockRejectedValue(new FxProviderError('FX_PROVIDER_UNAVAILABLE', 'unavailable')),
    };
    await expect(new CachedFxProvider(upstream, cache).getRate('USD', 'INR')).rejects.toMatchObject({
      statusCode: 502,
      code: 'FX_PROVIDER_UNAVAILABLE',
    });
  });
});
