import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AuthenticationError,
  IdempotencyConflictError,
  LocalPrice,
  QuoteExpiredError,
  RateLimitError,
  ServiceUnavailableError,
  TimeoutError,
  ValidationError,
  generateIdempotencyKey,
} from '../src/index.js';

const apiQuote = {
  quoteId: 'quote_123456789012345678901234', status: 'ACTIVE', mode: 'TEST', pricingMode: 'localized',
  sourceAmount: '49.0000', sourceCurrency: 'USD', localizedAmount: '1499.00', localizedCurrency: 'INR',
  targetMarket: 'IN', productType: 'saas', pricingModelVersion: 'v1',
  fx: { rate: '87.7500000000', provider: 'mock', asOf: null, convertedAmount: '4299.75' },
  adjustments: { affordabilityFactor: '0.350000', categoryFactor: '1.000000', rawRecommendedAmount: '1504.91' },
  constraints: { effectiveFloor: '0.00', effectiveCeiling: '4299.75', effectiveFloorConstraint: null, appliedConstraints: [], constraintsSatisfied: true },
  recommendation: { amount: '1499.00', currency: 'INR', range: { min: '1349.00', max: '1699.00' } },
  rounding: { strategy: 'nearest_local_price_point' }, createdAt: '2026-08-31T12:00:00.000Z', expiresAt: '2026-08-31T12:30:00.000Z',
};
const verification = { valid: true, quoteId: apiQuote.quoteId, status: 'ACTIVE', pricingMode: 'localized', checkout: { amount: '1499.00', currency: 'INR' }, expiresAt: apiQuote.expiresAt };
const jsonResponse = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json', ...headers },
});

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => { fetchMock = vi.fn(); vi.stubGlobal('fetch', fetchMock); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('@localprice/node', () => {
  it('uses the production domain by default', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { data: apiQuote }));
    await new LocalPrice({ apiKey: 'test-only' }).quotes.retrieve(apiQuote.quoteId);
    expect(fetchMock.mock.calls[0]![0]).toBe(`https://www.localpriceapi.online/v1/prices/quotes/${apiQuote.quoteId}`);
  });

  it('preserves custom server support and removes a trailing slash', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { data: verification }));
    await new LocalPrice({ apiKey: 'test-only', baseUrl: 'http://localhost:3000/' }).quotes.verify('quote/id');
    expect(fetchMock.mock.calls[0]![0]).toBe('http://localhost:3000/v1/prices/quotes/quote%2Fid/verify');
  });

  it('creates a quote and maps the REST response to the ergonomic SDK shape', async () => {
    fetchMock.mockResolvedValue(jsonResponse(201, { data: apiQuote }));
    const client = new LocalPrice({ apiKey: 'lp_test_safe_key', baseUrl: 'https://localprice.test' });
    const quote = await client.quotes.create({ amount: 49, currency: 'USD', targetMarket: 'IN', productType: 'saas' });
    expect(quote.id).toBe(apiQuote.quoteId);
    expect(quote.localized).toEqual({ amount: '1499.00', currency: 'INR' });
    expect(quote.pricingMode).toBe('localized');
    expect(fetchMock.mock.calls[0]![0]).toBe('https://localprice.test/v1/prices/quote');
  });

  it('creates an FX quote without a product type and sends the explicit mode', async () => {
    const fxQuote = { ...apiQuote, pricingMode: 'fx' as const, productType: null, pricingModelVersion: 'fx-v1' };
    fetchMock.mockResolvedValue(jsonResponse(201, { data: fxQuote }));
    const client = new LocalPrice({ apiKey: 'key' });
    const quote = await client.quotes.create({ amount: 49, currency: 'EUR', targetMarket: 'IN', pricingMode: 'fx' });
    expect(quote).toMatchObject({ pricingMode: 'fx', productType: null });
    expect(JSON.parse((fetchMock.mock.calls[0]![1] as RequestInit).body as string)).toEqual({
      amount: 49, currency: 'EUR', targetMarket: 'IN', pricingMode: 'fx',
    });
  });

  it('retrieves a quote with URL-safe ID encoding', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { data: apiQuote }));
    const client = new LocalPrice({ apiKey: 'key' });
    expect((await client.quotes.retrieve(apiQuote.quoteId)).id).toBe(apiQuote.quoteId);
    expect(fetchMock.mock.calls[0]![0]).toContain(apiQuote.quoteId);
  });

  it('verifies a quote and returns the checkout-safe values', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { data: verification }));
    const client = new LocalPrice({ apiKey: 'key' });
    const result = await client.quotes.verify(apiQuote.quoteId);
    expect(result.checkout).toEqual({ amount: '1499.00', currency: 'INR' });
    expect((fetchMock.mock.calls[0]![1] as RequestInit).method).toBe('POST');
  });

  it('automatically sends Authorization without exposing the key on the client', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { data: apiQuote }));
    const client = new LocalPrice({ apiKey: 'lp_test_super_secret' });
    expect(client).not.toHaveProperty('apiKey');
    await client.quotes.retrieve(apiQuote.quoteId);
    const headers = (fetchMock.mock.calls[0]![1] as RequestInit).headers as Headers;
    expect(headers.get('authorization')).toBe('Bearer lp_test_super_secret');
  });

  it('sends caller idempotency and request ID headers without generating hidden state', async () => {
    fetchMock.mockResolvedValue(jsonResponse(201, { data: apiQuote }));
    const client = new LocalPrice({ apiKey: 'key', requestId: 'service-default' });
    await client.quotes.create({ amount: 49, currency: 'USD', targetMarket: 'IN' }, { idempotencyKey: 'checkout-123', requestId: 'request-456' });
    const headers = (fetchMock.mock.calls[0]![1] as RequestInit).headers as Headers;
    expect(headers.get('idempotency-key')).toBe('checkout-123');
    expect(headers.get('x-request-id')).toBe('request-456');
    expect(generateIdempotencyKey()).toMatch(/^quote-[0-9a-f-]{36}$/);
  });

  it('times out instead of hanging', async () => {
    fetchMock.mockImplementation((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    }));
    const client = new LocalPrice({ apiKey: 'key', timeout: 5, maxRetries: 0 });
    await expect(client.quotes.retrieve(apiQuote.quoteId)).rejects.toBeInstanceOf(TimeoutError);
  });

  it('maps validation errors and propagates requestId', async () => {
    fetchMock.mockResolvedValue(jsonResponse(400, { requestId: 'req_validation', error: { code: 'VALIDATION_ERROR', message: 'Invalid amount' } }));
    const error = await new LocalPrice({ apiKey: 'key' }).quotes.create({ amount: -1, currency: 'USD', targetMarket: 'IN' }).catch((cause) => cause);
    expect(error).toBeInstanceOf(ValidationError);
    expect(error).toMatchObject({ code: 'VALIDATION_ERROR', status: 400, requestId: 'req_validation' });
  });

  it('maps authentication errors', async () => {
    fetchMock.mockResolvedValue(jsonResponse(401, { error: { code: 'API_KEY_INVALID', message: 'Invalid key' } }, { 'x-request-id': 'req_auth' }));
    await expect(new LocalPrice({ apiKey: 'bad' }).quotes.retrieve(apiQuote.quoteId)).rejects.toMatchObject({ constructor: AuthenticationError, requestId: 'req_auth' });
  });

  it('maps rate limits with Retry-After', async () => {
    fetchMock.mockResolvedValue(jsonResponse(429, { error: { code: 'RATE_LIMIT_EXCEEDED', message: 'Slow down' } }, { 'retry-after': '12' }));
    const error = await new LocalPrice({ apiKey: 'key', maxRetries: 0 }).quotes.retrieve(apiQuote.quoteId).catch((cause) => cause);
    expect(error).toBeInstanceOf(RateLimitError);
    expect(error.retryAfter).toBe(12);
  });

  it('maps quote expiry and idempotency conflict', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(410, { error: { code: 'QUOTE_EXPIRED', message: 'Expired' } }));
    await expect(new LocalPrice({ apiKey: 'key' }).quotes.verify(apiQuote.quoteId)).rejects.toBeInstanceOf(QuoteExpiredError);
    fetchMock.mockResolvedValueOnce(jsonResponse(409, { error: { code: 'IDEMPOTENCY_KEY_CONFLICT', message: 'Conflict' } }));
    await expect(new LocalPrice({ apiKey: 'key' }).quotes.create({ amount: 49, currency: 'USD', targetMarket: 'IN' }, { idempotencyKey: 'same' })).rejects.toBeInstanceOf(IdempotencyConflictError);
  });

  it('redacts the API key from SDK failures', async () => {
    const apiKey = 'lp_live_do_not_expose_this';
    fetchMock.mockRejectedValue(new Error(`network failed with ${apiKey}`));
    const error = await new LocalPrice({ apiKey, maxRetries: 0 }).quotes.retrieve(apiQuote.quoteId).catch((cause) => cause);
    expect(error).toBeInstanceOf(ServiceUnavailableError);
    expect(`${error.message} ${error.stack}`).not.toContain(apiKey);
  });

  it('retries temporary failures for safe operations', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(503, { error: { code: 'SERVICE_UNAVAILABLE', message: 'Temporary' } }));
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { data: apiQuote }));
    const quote = await new LocalPrice({ apiKey: 'key', maxRetries: 1 }).quotes.retrieve(apiQuote.quoteId);
    expect(quote.id).toBe(apiQuote.quoteId);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('retries quote creation only with an idempotency key and reuses that key', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(503, { error: { code: 'SERVICE_UNAVAILABLE', message: 'Temporary' } }));
    fetchMock.mockResolvedValueOnce(jsonResponse(201, { data: apiQuote }));
    const client = new LocalPrice({ apiKey: 'key', maxRetries: 1 });
    await client.quotes.create({ amount: 49, currency: 'USD', targetMarket: 'IN' }, { idempotencyKey: 'logical-operation' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    for (const call of fetchMock.mock.calls) expect((call[1] as RequestInit).headers as Headers).toSatisfy((headers: Headers) => headers.get('idempotency-key') === 'logical-operation');
  });

  it('never retries unsafe creation or validation failures', async () => {
    fetchMock.mockResolvedValue(jsonResponse(503, { error: { code: 'SERVICE_UNAVAILABLE', message: 'Temporary' } }));
    await expect(new LocalPrice({ apiKey: 'key', maxRetries: 2 }).quotes.create({ amount: 49, currency: 'USD', targetMarket: 'IN' })).rejects.toBeInstanceOf(ServiceUnavailableError);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fetchMock.mockClear();
    fetchMock.mockResolvedValue(jsonResponse(400, { error: { code: 'VALIDATION_ERROR', message: 'Bad input' } }));
    await expect(new LocalPrice({ apiKey: 'key', maxRetries: 2 }).quotes.create({ amount: -1, currency: 'USD', targetMarket: 'IN' }, { idempotencyKey: 'safe' })).rejects.toBeInstanceOf(ValidationError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
