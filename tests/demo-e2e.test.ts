import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { ACME_PLANS, createDemoApp } from '../examples/acme-ai/src/app.js';
import type { DemoQuote, LocalPriceClientLike } from '../examples/acme-ai/src/types.js';

const localizedByUsd: Record<number, string> = { 19: '599.00', 49: '1499.00', 99: '2999.00' };

const fixture = () => {
  const records = new Map<string, DemoQuote>(); let sequence = 0;
  const client: LocalPriceClientLike = { quotes: {
    create: vi.fn(async (input) => {
      sequence += 1; const quote: DemoQuote = { id: `quote_${String(sequence).padStart(24, '0')}`, status: 'ACTIVE', source: { amount: input.amount.toFixed(4), currency: 'USD' }, localized: { amount: localizedByUsd[input.amount]!, currency: 'INR' }, expiresAt: new Date(Date.now() + 1_800_000).toISOString() }; records.set(quote.id, quote); return quote;
    }),
    retrieve: vi.fn(async (quoteId) => { const quote = records.get(quoteId); if (!quote) throw Object.assign(new Error('missing'), { code: 'RESOURCE_NOT_FOUND' }); return quote; }),
    verify: vi.fn(async (quoteId) => { const quote = records.get(quoteId); if (!quote) throw Object.assign(new Error('missing'), { code: 'RESOURCE_NOT_FOUND' }); if (quote.status === 'EXPIRED') throw Object.assign(new Error('expired'), { code: 'QUOTE_EXPIRED' }); return { valid: true as const, quoteId, checkout: quote.localized, expiresAt: quote.expiresAt }; }),
  } };
  return { app: createDemoApp(client, (prefix) => `${prefix}-idempotency`), client, records };
};

describe('AcmeAI end-to-end LocalPrice integration', () => {
  it('creates, displays, retrieves, verifies, and sends the same INR price to checkout', async () => {
    const { app, client } = fixture();
    const pricing = await request(app).get('/api/prices');
    expect(pricing.status).toBe(200); expect(pricing.body.data).toHaveLength(3);
    expect(client.quotes.create).toHaveBeenCalledTimes(ACME_PLANS.length);
    const pro = pricing.body.data.find((plan: { id: string }) => plan.id === 'pro');
    expect(pro).toMatchObject({ global: { amount: 49, currency: 'USD' }, localized: { amount: '1499.00', currency: 'INR' } });

    const checkout = await request(app).post('/api/checkout').send({ planId: 'pro', quoteId: pro.quoteId });
    expect(checkout.status).toBe(200); expect(client.quotes.retrieve).toHaveBeenCalledWith(pro.quoteId); expect(client.quotes.verify).toHaveBeenCalledWith(pro.quoteId);
    expect(checkout.body.data).toMatchObject({ verifiedQuote: { amount: '1499.00', currency: 'INR' }, paymentSessionPayload: { amount: '1499.00', amountMinor: 149900, currency: 'INR' } });
  });

  it('ignores a malicious browser amount and uses the stored verified amount', async () => {
    const { app } = fixture(); const pricing = await request(app).get('/api/prices'); const pro = pricing.body.data.find((plan: { id: string }) => plan.id === 'pro');
    const checkout = await request(app).post('/api/checkout').send({ planId: 'pro', quoteId: pro.quoteId, amount: 14, currency: 'INR' });
    expect(checkout.status).toBe(200); expect(checkout.body.data.paymentSessionPayload.amount).toBe('1499.00'); expect(checkout.body.data.paymentSessionPayload.amount).not.toBe('14');
  });

  it('rejects using a cheaper plan quote for a more expensive plan', async () => {
    const { app, client } = fixture(); const pricing = await request(app).get('/api/prices'); const starter = pricing.body.data.find((plan: { id: string }) => plan.id === 'starter');
    const checkout = await request(app).post('/api/checkout').send({ planId: 'business', quoteId: starter.quoteId });
    expect(checkout.status).toBe(409); expect(checkout.body.error.code).toBe('QUOTE_PLAN_MISMATCH'); expect(client.quotes.verify).not.toHaveBeenCalled();
  });

  it('returns a friendly refresh instruction for an expired quote', async () => {
    const { app, records } = fixture(); const pricing = await request(app).get('/api/prices'); const pro = pricing.body.data.find((plan: { id: string }) => plan.id === 'pro'); const stored = records.get(pro.quoteId)!; records.set(pro.quoteId, { ...stored, status: 'EXPIRED' });
    const checkout = await request(app).post('/api/checkout').send({ planId: 'pro', quoteId: pro.quoteId });
    expect(checkout.status).toBe(409); expect(checkout.body.error).toEqual({ code: 'QUOTE_EXPIRED', message: 'Your localized price has expired. Please refresh the price.' });
  });

  it('does not expose raw dependency errors or credentials to the browser', async () => {
    const { app, client } = fixture(); vi.mocked(client.quotes.create).mockRejectedValueOnce(Object.assign(new Error('Bearer lp_test_secret'), { code: 'NETWORK_ERROR' }));
    const response = await request(app).get('/api/prices'); expect(response.status).toBe(503); expect(response.body.error).toEqual({ code: 'LOCALPRICE_UNAVAILABLE', message: 'Localized pricing is temporarily unavailable. Please try again.' }); expect(JSON.stringify(response.body)).not.toContain('lp_test');
  });
});
