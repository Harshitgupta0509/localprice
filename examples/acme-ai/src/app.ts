import express from 'express';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import type { LocalPriceClientLike } from './types.js';

export const ACME_PLANS = [
  { id: 'starter', name: 'Starter', amount: 19, description: 'For individuals exploring AI workflows.' },
  { id: 'pro', name: 'Pro', amount: 49, description: 'For professionals shipping with AI every day.' },
  { id: 'business', name: 'Business', amount: 99, description: 'For teams standardizing AI operations.' },
] as const;

const checkoutSchema = z.object({
  planId: z.enum(['starter', 'pro', 'business']),
  quoteId: z.string().regex(/^quote_[A-Za-z0-9_-]{24,32}$/),
});

const friendlyError = (error: unknown) => {
  const code = typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : 'LOCALPRICE_UNAVAILABLE';
  if (code === 'QUOTE_EXPIRED') return { status: 409, code, message: 'Your localized price has expired. Please refresh the price.' };
  if (code === 'RATE_LIMIT_EXCEEDED') return { status: 503, code, message: 'Localized pricing is busy. Please try again shortly.' };
  if (code.startsWith('API_KEY_')) return { status: 503, code: 'PRICING_CONFIGURATION_ERROR', message: 'Localized pricing is temporarily unavailable.' };
  if (code === 'REQUEST_TIMEOUT' || code === 'NETWORK_ERROR') return { status: 503, code: 'LOCALPRICE_UNAVAILABLE', message: 'Localized pricing is temporarily unavailable. Please try again.' };
  return { status: 502, code: 'LOCALPRICE_UNAVAILABLE', message: 'We could not confirm your localized price. Please try again.' };
};

export const createDemoApp = (client: LocalPriceClientLike, idempotencyKey: (prefix: string) => string) => {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '4kb' }));

  app.get('/api/prices', async (_request, response) => {
    try {
      const quotes = await Promise.all(ACME_PLANS.map(async (plan) => {
        const quote = await client.quotes.create(
          { amount: plan.amount, currency: 'USD', targetMarket: 'IN', productType: 'ai_tool' },
          { idempotencyKey: idempotencyKey(`acme-${plan.id}`) },
        );
        return { ...plan, global: { amount: plan.amount, currency: 'USD' }, localized: quote.localized, quoteId: quote.id, expiresAt: quote.expiresAt };
      }));
      response.json({ data: quotes });
    } catch (error) {
      const safe = friendlyError(error);
      response.status(safe.status).json({ error: { code: safe.code, message: safe.message } });
    }
  });

  app.post('/api/checkout', async (request, response) => {
    const parsed = checkoutSchema.safeParse(request.body);
    if (!parsed.success) {
      response.status(400).json({ error: { code: 'INVALID_CHECKOUT_REQUEST', message: 'Choose a valid plan and refresh its localized price.' } });
      return;
    }
    try {
      const plan = ACME_PLANS.find((candidate) => candidate.id === parsed.data.planId)!;
      const storedQuote = await client.quotes.retrieve(parsed.data.quoteId);
      if (storedQuote.source.currency !== 'USD' || Number(storedQuote.source.amount) !== plan.amount) {
        response.status(409).json({ error: { code: 'QUOTE_PLAN_MISMATCH', message: 'This price does not belong to the selected plan. Please refresh it.' } });
        return;
      }
      const verified = await client.quotes.verify(parsed.data.quoteId);
      const amountMinor = Math.round(Number(verified.checkout.amount) * 100);
      response.json({
        data: {
          mode: 'MOCK_PAYMENT_PROVIDER',
          message: 'No payment was processed. This is the exact verified payload AcmeAI would send to its payment provider.',
          plan: { id: plan.id, name: plan.name },
          verifiedQuote: { quoteId: verified.quoteId, amount: verified.checkout.amount, currency: verified.checkout.currency },
          paymentSessionPayload: { amount: verified.checkout.amount, amountMinor, currency: verified.checkout.currency },
        },
      });
    } catch (error) {
      const safe = friendlyError(error);
      response.status(safe.status).json({ error: { code: safe.code, message: safe.message } });
    }
  });

  const currentDirectory = dirname(fileURLToPath(import.meta.url));
  const publicDirectory = join(currentDirectory, '..', 'public');
  app.use(express.static(publicDirectory));
  app.get('*splat', (_request, response) => response.sendFile(join(publicDirectory, 'index.html')));
  return app;
};
