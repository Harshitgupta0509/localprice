import { Prisma } from '@prisma/client';
import type { Quote } from '@prisma/client';
import { Decimal } from 'decimal.js';
import request from 'supertest';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { FxProviderError } from '../src/services/fx/fx.errors.js';
import { generateApiKey } from '../src/domain/auth/api-key.js';
import type { GeneratedApiKey } from '../src/domain/auth/api-key.js';

const { getRateMock, consumeRateLimitMock } = vi.hoisted(() => ({
  getRateMock: vi.fn(),
  consumeRateLimitMock: vi.fn(),
}));
const quotes = new Map<string, Quote>();
const apiKeys = new Map<string, Record<string, any>>();
let failLastUsedUpdate = false;
const projectSettings = { requireBuyerCountry: false };

const ORGANIZATION_A = '10000000-0000-4000-8000-000000000001';
const ORGANIZATION_B = '10000000-0000-4000-8000-000000000002';
const PROJECT_A = '20000000-0000-4000-8000-000000000001';
const PROJECT_B = '20000000-0000-4000-8000-000000000002';

let testKeyA: GeneratedApiKey;
let liveKeyA: GeneratedApiKey;
let testKeyB: GeneratedApiKey;
let revokedKeyA: GeneratedApiKey;

vi.mock('../src/services/fx/cached-fx.provider.js', () => ({
  fxProvider: { getRate: getRateMock },
}));

vi.mock('../src/services/rate-limit.service.js', () => ({
  projectRateLimiter: { consume: consumeRateLimitMock },
}));

// HTTP contract suite; durable transactions are covered by PostgreSQL integration tests.
vi.mock('../src/services/business-operation.service.js', async () => {
  const quotes = await import('../src/services/quote.service.js');
  return { businessOperations: {
    create: async (input: any, auth: any) => ({ quote: await quotes.createQuote(input, auth), replayed: false }),
    verify: (quoteId: string, auth: any, paymentCountry?: string) => quotes.verifyQuote(quoteId, auth, new Date(), undefined, paymentCountry),
  } };
});
vi.mock('../src/middleware/request-metrics.js', () => ({ requestMetrics: (_req: any, _res: any, next: any) => next() }));

const decimalFields = [
  'sourceAmount',
  'localizedAmount',
  'fxRate',
  'fxEquivalentAmount',
  'affordabilityFactor',
  'categoryFactor',
  'rawRecommendedAmount',
  'effectiveFloor',
  'effectiveCeiling',
  'rangeMin',
  'rangeMax',
  'sellerCostFxRate',
] as const;

vi.mock('../src/lib/prisma.js', () => ({
  prisma: {
    quote: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const normalized = { ...data } as Record<string, unknown>;
        for (const field of decimalFields) {
          if (normalized[field] !== undefined && normalized[field] !== null) {
            normalized[field] = new Prisma.Decimal(normalized[field] as Prisma.Decimal.Value);
          }
        }
        const quote = {
          ...normalized,
          id: crypto.randomUUID(),
          createdAt: new Date(),
        } as Quote;
        quotes.set(quote.publicId, quote);
        return quote;
      }),
      findFirst: vi.fn(async ({ where }: { where: { publicId: string; projectId: string; apiMode: string } }) => {
        const quote = quotes.get(where.publicId);
        return quote?.projectId === where.projectId && quote.apiMode === where.apiMode ? quote : null;
      }),
    },
    apiKey: {
      findUnique: vi.fn(async ({ where }: { where: { keyPrefix?: string; id?: string } }) => {
        if (where.keyPrefix) return apiKeys.get(where.keyPrefix) ?? null;
        return [...apiKeys.values()].find((key) => key.id === where.id) ?? null;
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        if (failLastUsedUpdate && 'lastUsedAt' in data) throw new Error('tracking unavailable');
        const record = [...apiKeys.values()].find((key) => key.id === where.id);
        if (!record) throw new Error('API key not found');
        Object.assign(record, data);
        return record;
      }),
    },
    project: {
      findFirst: vi.fn(async ({ where }: { where: { id: string } }) => ({ id: where.id, pricingConfig: null, ...projectSettings })),
    },
    apiUsageDaily: {
      upsert: vi.fn(async () => ({})),
    },
  },
}));

const { createApp } = await import('../src/app.js');
const app = createApp();

const validPayload = {
  amount: 49,
  currency: 'USD',
  targetMarket: 'IN',
  productType: 'saas',
};

const apiKeyRecord = (
  generated: GeneratedApiKey,
  id: string,
  projectId: string,
  organizationId: string,
  status: 'ACTIVE' | 'REVOKED' = 'ACTIVE',
) => ({
  id,
  projectId,
  keyPrefix: generated.keyPrefix,
  secretHash: generated.secretHash,
  secretSalt: generated.secretSalt,
  mode: generated.mode,
  status,
  lastUsedAt: null,
  createdAt: new Date('2026-08-30T00:00:00.000Z'),
  revokedAt: status === 'REVOKED' ? new Date('2026-08-30T01:00:00.000Z') : null,
  project: { organizationId, status: 'ACTIVE', liveStatus: 'APPROVED', organization: { accessStatus: 'APPROVED' } },
  allowedIps: [] as string[],
});

beforeAll(async () => {
  [testKeyA, liveKeyA, testKeyB, revokedKeyA] = await Promise.all([
    generateApiKey('TEST'),
    generateApiKey('LIVE'),
    generateApiKey('TEST'),
    generateApiKey('TEST'),
  ]);
});

beforeEach(() => {
  quotes.clear();
  apiKeys.clear();
  failLastUsedUpdate = false;
  projectSettings.requireBuyerCountry = false;
  const records = [
    apiKeyRecord(testKeyA, '30000000-0000-4000-8000-000000000001', PROJECT_A, ORGANIZATION_A),
    apiKeyRecord(liveKeyA, '30000000-0000-4000-8000-000000000002', PROJECT_A, ORGANIZATION_A),
    apiKeyRecord(testKeyB, '30000000-0000-4000-8000-000000000003', PROJECT_B, ORGANIZATION_B),
    apiKeyRecord(revokedKeyA, '30000000-0000-4000-8000-000000000004', PROJECT_A, ORGANIZATION_A, 'REVOKED'),
  ];
  for (const record of records) apiKeys.set(record.keyPrefix, record);
  getRateMock.mockReset();
  consumeRateLimitMock.mockReset();
  consumeRateLimitMock.mockResolvedValue({
    limit: 100,
    remaining: 99,
    resetAt: 1_788_000_060,
    retryAfter: 60,
    exceeded: false,
  });
  getRateMock.mockImplementation(async (currency: string) => ({
    sourceCurrency: currency,
    targetCurrency: 'INR',
    rate: currency === 'INR' ? new Decimal(1) : new Decimal('87.7551020408'),
    provider: currency === 'INR' ? 'identity' : 'mock-fx',
    asOf: new Date('2026-08-30T00:00:00.000Z'),
  }));
});

const authorizedPost = (path: string, key = testKeyA.fullKey) =>
  request(app).post(path).set('Authorization', `Bearer ${key}`);

const authorizedGet = (path: string, key = testKeyA.fullKey) =>
  request(app).get(path).set('Authorization', `Bearer ${key}`);

afterEach(() => {
  vi.useRealTimers();
});

describe('LocalPrice API', () => {
  it('returns API health', async () => {
    const response = await request(app).get('/health');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok' });
    expect(response.headers['x-request-id']).toMatch(/^req_/);
    expect(response.headers['x-content-type-options']).toBe('nosniff');
  });

  it('exposes the secret-free OpenAPI document in the enabled docs environment', async () => {
    const response = await request(app).get('/docs/openapi.json');
    expect(response.status).toBe(200);
    expect(response.body.info.version).toBe('1.0.0-early-access');
    expect(response.body.info.description).toContain('New organizations are PENDING');
    expect(response.body.components.securitySchemes.ApiKeyAuth.scheme).toBe('bearer');
    expect(JSON.stringify(response.body)).not.toContain('lp_test_replace_me');
  });

  it('rejects browser origins outside the configured CORS allowlist', async () => {
    const response = await request(app).get('/health').set('Origin', 'https://untrusted.example');
    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('CORS_ORIGIN_DENIED');
  });

  it('allows dashboard mutation preflights from the configured origin', async () => {
    const response = await request(app).options('/v1/dashboard/organizations/10000000-0000-4000-8000-000000000001')
      .set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'PATCH');
    expect(response.status).toBe(204);
    expect(response.headers['access-control-allow-methods']).toContain('PATCH');
  });

  it('allows the dashboard on the request own deployment origin', async () => {
    const response = await request(app).options('/v1/dashboard/auth/signup')
      .set('Origin', 'https://localprice-preview.vercel.app')
      .set('X-Forwarded-Host', 'localprice-preview.vercel.app')
      .set('X-Forwarded-Proto', 'https')
      .set('Access-Control-Request-Method', 'POST');
    expect(response.status).toBe(204);
    expect(response.headers['access-control-allow-origin']).toBe('https://localprice-preview.vercel.app');
  });

  it('preserves a safe caller request ID and includes it in errors', async () => {
    const response = await request(app)
      .post('/v1/prices/quote')
      .set('X-Request-Id', 'checkout-attempt_123')
      .send(validPayload);
    expect(response.status).toBe(401);
    expect(response.headers['x-request-id']).toBe('checkout-attempt_123');
    expect(response.body.requestId).toBe('checkout-attempt_123');
  });

  it('replaces an unsafe caller request ID', async () => {
    const response = await request(app).get('/health').set('X-Request-Id', 'unsafe id with spaces');
    expect(response.headers['x-request-id']).toMatch(/^req_/);
    expect(response.headers['x-request-id']).not.toBe('unsafe id with spaces');
  });

  it('rejects an oversized JSON body with a controlled 413', async () => {
    const response = await request(app)
      .post('/v1/prices/quote')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ padding: 'x'.repeat(20_000) }));
    expect(response.status).toBe(413);
    expect(response.body.error.code).toBe('REQUEST_TOO_LARGE');
    expect(response.body.requestId).toBe(response.headers['x-request-id']);
  });

  it('rejects a missing API key', async () => {
    const response = await request(app).post('/v1/prices/quote').send(validPayload);
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('API_KEY_MISSING');
  });

  it('rejects a malformed Authorization header', async () => {
    const response = await request(app)
      .post('/v1/prices/quote')
      .set('Authorization', testKeyA.fullKey)
      .send(validPayload);
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('API_KEY_INVALID');
  });

  it('rejects an invalid API key', async () => {
    const lastCharacter = testKeyA.fullKey.endsWith('A') ? 'B' : 'A';
    const invalidKey = `${testKeyA.fullKey.slice(0, -1)}${lastCharacter}`;
    const response = await authorizedPost('/v1/prices/quote', invalidKey).send(validPayload);
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('API_KEY_INVALID');
  });

  it('rejects a revoked API key', async () => {
    const response = await authorizedPost('/v1/prices/quote', revokedKeyA.fullKey).send(validPayload);
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('API_KEY_REVOKED');
  });

  it('accepts a valid LIVE API key and creates a LIVE quote', async () => {
    const response = await authorizedPost('/v1/prices/quote', liveKeyA.fullKey).send(validPayload);
    expect(response.status).toBe(201);
    expect(response.body.data.mode).toBe('LIVE');
  });

  it('returns rate-limit metadata on protected responses', async () => {
    const response = await authorizedPost('/v1/prices/quote').send(validPayload);
    expect(response.status).toBe(201);
    expect(response.headers['ratelimit-limit']).toBe('100');
    expect(response.headers['ratelimit-remaining']).toBe('99');
    expect(response.headers['ratelimit-reset']).toBe('1788000060');
  });

  it('returns 429 with retry metadata when the project bucket is exhausted', async () => {
    consumeRateLimitMock.mockResolvedValueOnce({
      limit: 100,
      remaining: 0,
      resetAt: 1_788_000_012,
      retryAfter: 12,
      exceeded: true,
    });
    const response = await authorizedPost('/v1/prices/quote').send(validPayload);
    expect(response.status).toBe(429);
    expect(response.body.error.code).toBe('RATE_LIMIT_EXCEEDED');
    expect(response.headers['retry-after']).toBe('12');
    expect(quotes.size).toBe(0);
  });

  it('updates lastUsedAt after successful authentication', async () => {
    const before = apiKeys.get(testKeyA.keyPrefix)?.lastUsedAt;
    expect(before).toBeNull();
    await authorizedPost('/v1/prices/quote').send(validPayload);
    expect(apiKeys.get(testKeyA.keyPrefix)?.lastUsedAt).toBeInstanceOf(Date);
  });

  it('continues authentication if last-used tracking fails', async () => {
    failLastUsedUpdate = true;
    const response = await authorizedPost('/v1/prices/quote').send(validPayload);
    expect(response.status).toBe(201);
  });

  it('stores only a salt and derived hash, never the full API key', () => {
    const stored = apiKeys.get(testKeyA.keyPrefix);
    const secret = testKeyA.fullKey.slice(testKeyA.keyPrefix.length + 1);
    expect(stored?.secretHash).not.toBe(testKeyA.fullKey);
    expect(stored?.secretHash).not.toContain(secret);
    expect(stored?.secretSalt).not.toContain(secret);
  });

  it('creates a V1 INR recommendation with explainability metadata', async () => {
    const response = await authorizedPost('/v1/prices/quote').send(validPayload);
    expect(response.status).toBe(201);
    expect(response.body.data.quoteId).toMatch(/^quote_[A-Za-z0-9_-]{24}$/);
    expect(response.body.data).toMatchObject({
      status: 'ACTIVE',
      mode: 'TEST',
      pricingMode: 'localized',
      sourceAmount: '49.0000',
      sourceCurrency: 'USD',
      localizedAmount: '1499.00',
      localizedCurrency: 'INR',
      targetMarket: 'IN',
      productType: 'saas',
      pricingModelVersion: 'v1',
      fx: { rate: '87.7551020408', provider: 'mock-fx', convertedAmount: '4300.00' },
      adjustments: {
        affordabilityFactor: '0.350000',
        categoryFactor: '1.000000',
        rawRecommendedAmount: '1505.00',
      },
      recommendation: { amount: '1499.00', currency: 'INR' },
      rounding: { strategy: 'nearest_local_price_point' },
    });
  });

  it('persists the pricing audit fields', async () => {
    const response = await authorizedPost('/v1/prices/quote').send(validPayload);
    const stored = quotes.get(response.body.data.quoteId);
    expect(stored?.pricingModelVersion).toBe('v1');
    expect(stored?.pricingMode).toBe('LOCALIZED');
    expect(stored?.fxEquivalentAmount?.toFixed(2)).toBe('4300.00');
    expect(stored?.rawRecommendedAmount?.toFixed(2)).toBe('1505.00');
    expect(stored?.rangeMin).not.toBeNull();
    expect(stored?.rangeMax).not.toBeNull();
  });

  it.each([
    ['USD', '99.4355102', '4872.34'],
    ['EUR', '95.125', '4661.13'],
    ['JPY', '0.58875', '28.85'],
    ['KRW', '0.06425', '3.15'],
    ['AED', '23.901', '1171.15'],
  ] as const)('creates and persists a direct %s to INR FX quote', async (currency, rate, expected) => {
    getRateMock.mockResolvedValueOnce({
      sourceCurrency: currency,
      targetCurrency: 'INR',
      rate: new Decimal(rate),
      provider: 'mock-fx',
      asOf: new Date('2026-08-30T00:00:00.000Z'),
    });
    const response = await authorizedPost('/v1/prices/quote').send({
      amount: 49,
      currency,
      targetMarket: 'IN',
      pricingMode: 'fx',
    });
    expect(response.status).toBe(201);
    expect(response.body.data).toMatchObject({
      pricingMode: 'fx',
      productType: null,
      localizedAmount: expected,
      localizedCurrency: 'INR',
      pricingModelVersion: 'fx-v1',
      fx: { rate: new Decimal(rate).toFixed(10), provider: 'mock-fx', convertedAmount: expected },
      adjustments: { affordabilityFactor: null, categoryFactor: null, rawRecommendedAmount: null },
      recommendation: { amount: expected, currency: 'INR', range: { min: null, max: null } },
      rounding: { strategy: 'currency_precision_half_up' },
    });
    const stored = quotes.get(response.body.data.quoteId);
    expect(stored).toMatchObject({ pricingMode: 'FX', productType: null, pricingModelVersion: 'fx-v1' });
    expect(stored?.localizedAmount.toFixed(2)).toBe(expected);
    expect(getRateMock).toHaveBeenCalledOnce();
  });

  it('keeps omitted pricingMode backward-compatible with explicit localized mode', async () => {
    const implicit = await authorizedPost('/v1/prices/quote').send(validPayload);
    const explicit = await authorizedPost('/v1/prices/quote').send({ ...validPayload, pricingMode: 'localized' });
    expect(implicit.status).toBe(201);
    expect(explicit.status).toBe(201);
    expect(explicit.body.data).toMatchObject({
      pricingMode: 'localized',
      localizedAmount: implicit.body.data.localizedAmount,
      pricingModelVersion: 'v1',
    });
  });

  it('retrieves the same stored V1 quote by ID', async () => {
    const created = await authorizedPost('/v1/prices/quote').send(validPayload);
    const response = await authorizedGet(`/v1/prices/quotes/${created.body.data.quoteId}`);
    expect(response.status).toBe(200);
    expect(response.body.data).toEqual(created.body.data);
  });

  it('does not let Project B retrieve Project A quote', async () => {
    const created = await authorizedPost('/v1/prices/quote').send(validPayload);
    const response = await authorizedGet(`/v1/prices/quotes/${created.body.data.quoteId}`, testKeyB.fullKey);
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('RESOURCE_NOT_FOUND');
  });

  it('does not let Project B verify Project A quote', async () => {
    const created = await authorizedPost('/v1/prices/quote').send(validPayload);
    const response = await authorizedPost(
      `/v1/prices/quotes/${created.body.data.quoteId}/verify`,
      testKeyB.fullKey,
    );
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('RESOURCE_NOT_FOUND');
  });

  it('does not let a LIVE key access a TEST quote in the same project', async () => {
    const created = await authorizedPost('/v1/prices/quote').send(validPayload);
    const response = await authorizedGet(
      `/v1/prices/quotes/${created.body.data.quoteId}`,
      liveKeyA.fullKey,
    );
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('RESOURCE_NOT_FOUND');
  });

  it('does not let a TEST key access a LIVE quote in the same project', async () => {
    const created = await authorizedPost('/v1/prices/quote', liveKeyA.fullKey).send(validPayload);
    const response = await authorizedGet(`/v1/prices/quotes/${created.body.data.quoteId}`);
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('RESOURCE_NOT_FOUND');
  });

  it('verifies an active quote and returns only its stored checkout amount', async () => {
    const created = await authorizedPost('/v1/prices/quote').send(validPayload);
    const response = await authorizedPost(`/v1/prices/quotes/${created.body.data.quoteId}/verify`)
      .send({ amount: '0.01', currency: 'USD' });

    expect(response.status).toBe(200);
    expect(response.body.data).toEqual({
      valid: true,
      quoteId: created.body.data.quoteId,
      status: 'ACTIVE',
      pricingMode: 'localized',
      checkout: { amount: '1499.00', currency: 'INR' },
      buyerCountry: null,
      paymentCountry: null,
      expiresAt: created.body.data.expiresAt,
    });
  });

  it('retrieves, verifies, expires, and isolates FX quotes like localized quotes', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-08-30T12:00:00.000Z'));
    const created = await authorizedPost('/v1/prices/quote').send({
      amount: 49, currency: 'USD', targetMarket: 'IN', pricingMode: 'fx',
    });
    expect(created.status).toBe(201);

    const retrieved = await authorizedGet(`/v1/prices/quotes/${created.body.data.quoteId}`);
    expect(retrieved.body.data).toEqual(created.body.data);
    const verified = await authorizedPost(`/v1/prices/quotes/${created.body.data.quoteId}/verify`)
      .send({ amount: '14.00', currency: 'INR' });
    expect(verified.body.data).toMatchObject({ pricingMode: 'fx', checkout: { amount: '4300.00', currency: 'INR' } });
    expect(verified.body.data.checkout.amount).not.toBe('14.00');

    const isolated = await authorizedGet(`/v1/prices/quotes/${created.body.data.quoteId}`, testKeyB.fullKey);
    expect(isolated.status).toBe(404);
    const liveIsolated = await authorizedGet(`/v1/prices/quotes/${created.body.data.quoteId}`, liveKeyA.fullKey);
    expect(liveIsolated.status).toBe(404);
    vi.setSystemTime(new Date('2026-08-30T12:30:00.001Z'));
    const expired = await authorizedPost(`/v1/prices/quotes/${created.body.data.quoteId}/verify`);
    expect(expired.status).toBe(410);
    expect(expired.body.error.code).toBe('QUOTE_EXPIRED');
  });

  it('reports expiry on GET and rejects verification without real waiting', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-08-30T12:00:00.000Z'));
    const created = await authorizedPost('/v1/prices/quote').send(validPayload);
    vi.setSystemTime(new Date('2026-08-30T12:30:00.001Z'));

    const getResponse = await authorizedGet(`/v1/prices/quotes/${created.body.data.quoteId}`);
    expect(getResponse.status).toBe(200);
    expect(getResponse.body.data.status).toBe('EXPIRED');

    const verifyResponse = await authorizedPost(`/v1/prices/quotes/${created.body.data.quoteId}/verify`);
    expect(verifyResponse.status).toBe(410);
    expect(verifyResponse.body.error.code).toBe('QUOTE_EXPIRED');
    expect(verifyResponse.body.error.details.valid).toBe(false);
  });

  it('rejects an invalidated quote', async () => {
    const created = await authorizedPost('/v1/prices/quote').send(validPayload);
    const stored = quotes.get(created.body.data.quoteId);
    if (!stored) throw new Error('Expected stored test quote');
    quotes.set(stored.publicId, { ...stored, status: 'INVALIDATED', invalidatedAt: new Date() });

    const response = await authorizedPost(`/v1/prices/quotes/${stored.publicId}/verify`);
    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('QUOTE_INVALIDATED');
  });

  it('rejects a stored record that fails checkout integrity validation', async () => {
    const created = await authorizedPost('/v1/prices/quote').send(validPayload);
    const stored = quotes.get(created.body.data.quoteId);
    if (!stored) throw new Error('Expected stored test quote');
    quotes.set(stored.publicId, { ...stored, localizedCurrency: 'USD' });

    const response = await authorizedPost(`/v1/prices/quotes/${stored.publicId}/verify`);
    expect(response.status).toBe(422);
    expect(response.body.error.code).toBe('QUOTE_NOT_VALID_FOR_CHECKOUT');
  });

  it('applies seller constraints in an HTTP request', async () => {
    const response = await authorizedPost('/v1/prices/quote').send({
      ...validPayload,
      sellerConstraints: { minimumLocalizedPriceINR: 1600 },
    });
    expect(response.status).toBe(201);
    expect(Number(response.body.data.localizedAmount)).toBeGreaterThanOrEqual(1600);
    expect(response.body.data.constraints.effectiveFloorConstraint).toBe('minimum_localized_price');
  });

  it('rejects seller constraints in FX mode with a clear domain error', async () => {
    const response = await authorizedPost('/v1/prices/quote').send({
      amount: 49,
      currency: 'USD',
      targetMarket: 'IN',
      pricingMode: 'fx',
      sellerConstraints: { minimumLocalizedPriceINR: 1000 },
    });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('CONSTRAINT_NOT_SUPPORTED_FOR_FX_MODE');
  });

  it('requires productType for localized mode when the project has no default', async () => {
    const response = await authorizedPost('/v1/prices/quote').send({
      amount: 49, currency: 'USD', targetMarket: 'IN', pricingMode: 'localized',
    });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('PRODUCT_TYPE_REQUIRED');
  });

  it('rejects FX amounts that round to zero instead of persisting unusable quotes', async () => {
    getRateMock.mockResolvedValueOnce({ rate: new Decimal('0.06'), provider: 'mock-fx', asOf: new Date() });
    const response = await authorizedPost('/v1/prices/quote').send({
      amount: 0.0001, currency: 'KRW', targetMarket: 'IN', pricingMode: 'fx',
    });
    expect(response.status).toBe(422);
    expect(response.body.error.code).toBe('PRICE_BELOW_MINIMUM');
    expect(quotes.size).toBe(0);
  });

  it('returns 422 when validly-shaped seller constraints conflict with the FX ceiling', async () => {
    const response = await authorizedPost('/v1/prices/quote').send({
      ...validPayload,
      sellerConstraints: { minimumLocalizedPriceINR: 5000 },
    });
    expect(response.status).toBe(422);
    expect(response.body.error.code).toBe('CONSTRAINT_CONFLICT');
  });

  it('returns a controlled FX provider error', async () => {
    getRateMock.mockRejectedValueOnce(new FxProviderError('FX_PROVIDER_UNAVAILABLE', 'Unable to retrieve a current FX rate'));
    const response = await authorizedPost('/v1/prices/quote').send(validPayload);
    expect(response.status).toBe(502);
    expect(response.body.error.code).toBe('FX_PROVIDER_UNAVAILABLE');
  });

  it.each([
    [{ ...validPayload, currency: 'CHF' }],
    [{ ...validPayload, amount: 0 }],
    [{ ...validPayload, amount: 1.00001 }],
    [{ ...validPayload, productType: 'ebook' }],
    [{ ...validPayload, targetMarket: 'US' }],
    [{ ...validPayload, pricingMode: 'regional' }],
    [{ ...validPayload, sellerConstraints: { minimumLocalizedPriceINR: -1 } }],
  ])('rejects invalid input %#', async (payload) => {
    const response = await authorizedPost('/v1/prices/quote').send(payload);
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects a malformed request body', async () => {
    const response = await authorizedPost('/v1/prices/quote').send({ amount: '49', currency: 'USD' });
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects syntactically invalid JSON', async () => {
    const response = await authorizedPost('/v1/prices/quote')
      .set('Content-Type', 'application/json')
      .send('{"amount":49');
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_JSON');
  });

  it('returns 404 for a nonexistent quote', async () => {
    const response = await authorizedGet('/v1/prices/quotes/quote_000000000000000000000000');
    expect(response.status).toBe(404);
    expect(response.body.error).toEqual({ code: 'RESOURCE_NOT_FOUND', message: 'Quote not found' });
  });

  it('returns 404 when verifying a nonexistent quote', async () => {
    const response = await authorizedPost('/v1/prices/quotes/quote_000000000000000000000000/verify');
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('RESOURCE_NOT_FOUND');
  });

  it.each([
    '/v1/prices/quotes/not-a-quote',
    '/v1/prices/quotes/not-a-quote/verify',
  ])('rejects malformed public quote IDs at %s', async (path) => {
    const response = path.endsWith('/verify') ? await authorizedPost(path) : await authorizedGet(path);
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('Phase 3 protection', () => {
  it('refuses an India price for a buyer the seller places outside India', async () => {
    const response = await authorizedPost('/v1/prices/quote').send({ ...validPayload, buyerCountry: 'us' });
    expect(response.status).toBe(422);
    expect(response.body.error).toMatchObject({ code: 'BUYER_OUTSIDE_MARKET', details: { buyerCountry: 'US', targetMarket: 'IN' } });
  });

  it('records the buyer country on the quote and returns it at checkout', async () => {
    const created = await authorizedPost('/v1/prices/quote').send({ ...validPayload, buyerCountry: 'IN' });
    expect(created.status).toBe(201);
    expect(created.body.data.buyerCountry).toBe('IN');
    const verified = await authorizedPost(`/v1/prices/quotes/${created.body.data.quoteId}/verify`).send({ paymentCountry: 'IN' });
    expect(verified.body.data).toMatchObject({ valid: true, buyerCountry: 'IN', paymentCountry: 'IN' });
  });

  it('requires buyerCountry when the project asks for it', async () => {
    projectSettings.requireBuyerCountry = true;
    const response = await authorizedPost('/v1/prices/quote').send(validPayload);
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('BUYER_COUNTRY_REQUIRED');
  });

  it('will not confirm an India price for a foreign payment method', async () => {
    const created = await authorizedPost('/v1/prices/quote').send(validPayload);
    const response = await authorizedPost(`/v1/prices/quotes/${created.body.data.quoteId}/verify`).send({ paymentCountry: 'GB' });
    expect(response.status).toBe(422);
    expect(response.body.error).toMatchObject({ code: 'PAYMENT_COUNTRY_MISMATCH', details: { valid: false, paymentCountry: 'GB' } });
  });

  it('still verifies without a body', async () => {
    const created = await authorizedPost('/v1/prices/quote').send(validPayload);
    const response = await authorizedPost(`/v1/prices/quotes/${created.body.data.quoteId}/verify`);
    expect(response.status).toBe(200);
  });

  it('blocks LIVE keys until the project is approved for LIVE', async () => {
    apiKeys.get(liveKeyA.keyPrefix)!.project.liveStatus = 'REQUESTED';
    const pending = await authorizedPost('/v1/prices/quote', liveKeyA.fullKey).send(validPayload);
    expect(pending.status).toBe(403);
    expect(pending.body.error.code).toBe('LIVE_ACCESS_REQUIRED');
    apiKeys.get(liveKeyA.keyPrefix)!.project.liveStatus = 'SUSPENDED';
    const suspended = await authorizedPost('/v1/prices/quote', liveKeyA.fullKey).send(validPayload);
    expect(suspended.body.error.code).toBe('LIVE_ACCESS_SUSPENDED');
    const test = await authorizedPost('/v1/prices/quote').send(validPayload);
    expect(test.status).toBe(201);
  });

  it('only accepts a restricted key from its allowed addresses', async () => {
    apiKeys.get(testKeyA.keyPrefix)!.allowedIps = ['198.51.100.0/24'];
    const blocked = await authorizedPost('/v1/prices/quote').send(validPayload);
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('API_KEY_IP_NOT_ALLOWED');
    apiKeys.get(testKeyA.keyPrefix)!.allowedIps = ['127.0.0.1', '::1'];
    const allowed = await authorizedPost('/v1/prices/quote').send(validPayload);
    expect(allowed.status).toBe(201);
  });
});
