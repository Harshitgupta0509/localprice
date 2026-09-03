import { afterEach, describe, expect, it, vi } from 'vitest';
import { FrankfurterProvider } from '../src/services/fx/frankfurter.provider.js';

afterEach(() => vi.unstubAllGlobals());

const frankfurterRate = (base: string, quote = 'INR', rate = 87.75) => ({ date: '2026-09-02', base, quote, rate });

describe('FrankfurterProvider', () => {
  it.each(['USD', 'EUR', 'JPY', 'KRW', 'AED'] as const)('validates a %s → INR pair response', async (source) => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify(frankfurterRate(source)), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const result = await new FrankfurterProvider().getRate(source, 'INR');
    expect(result).toMatchObject({ sourceCurrency: source, targetCurrency: 'INR', provider: 'frankfurter' });
    expect(result.rate.isPositive()).toBe(true);
    expect(result.asOf?.toISOString()).toBe('2026-09-02T00:00:00.000Z');
    expect(fetchMock).toHaveBeenCalledWith(`https://fx.test/v2/rate/${source}/INR`, expect.any(Object));
  });

  it('maps a Frankfurter standard error response to a controlled error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ message: 'Could not find currency XXX' }), { status: 404 })));
    await expect(new FrankfurterProvider().getRate('USD', 'INR')).rejects.toMatchObject({ statusCode: 502, code: 'FX_PROVIDER_ERROR' });
  });

  it('rejects malformed pair data', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ date: 'not-a-date', base: 'USD', quote: 'INR', rate: 'bad' }), { status: 200 })));
    await expect(new FrankfurterProvider().getRate('USD', 'INR')).rejects.toMatchObject({ statusCode: 502, code: 'FX_PROVIDER_INVALID_RESPONSE' });
  });

  it('does not call Frankfurter for INR to INR', async () => {
    const fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock);
    expect((await new FrankfurterProvider().getRate('INR', 'INR')).rate.toFixed(2)).toBe('1.00');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
