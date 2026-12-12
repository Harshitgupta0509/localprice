import type { Request, Response } from 'express';
import { idempotencyKeySchema, type CreateQuoteInput } from '../schemas/quote.schema.js';
import * as quoteService from '../services/quote.service.js';
import { businessOperations } from '../services/business-operation.service.js';
import { getPublishedPriceList } from '../services/pricing-strategy.service.js';
import type { PlanQuoteInput } from '../schemas/strategy.schema.js';
import { AppError } from '../utils/app-error.js';

export const createQuote = async (request: Request, response: Response): Promise<void> => {
  const suppliedKey = request.get('idempotency-key');
  const parsedKey = suppliedKey === undefined ? undefined : idempotencyKeySchema.safeParse(suppliedKey);
  if (parsedKey && !parsedKey.success) throw new AppError(400, 'VALIDATION_ERROR', 'Idempotency-Key header is invalid');
  const result = await businessOperations.create(request.body as CreateQuoteInput | PlanQuoteInput, request.auth, parsedKey?.data);
  response.locals.idempotencyReplayed = result.replayed;
  request.log.info({ quoteId: result.quote.quoteId, idempotencyReplayed: result.replayed }, 'Quote request completed');
  if (suppliedKey !== undefined) response.setHeader('Idempotency-Replayed', String(result.replayed));
  response.status(201).json({ data: result.quote });
};

export const getQuote = async (request: Request, response: Response): Promise<void> => {
  const quote = await quoteService.getQuoteById(request.params.quoteId as string, request.auth);
  response.status(200).json({ data: quote });
};

export const verifyQuote = async (request: Request, response: Response): Promise<void> => {
  const result = await businessOperations.verify(request.params.quoteId as string, request.auth, (request.body as { paymentCountry?: string } | undefined)?.paymentCountry);
  request.log.info({ quoteId: result.quoteId }, 'Quote verified');
  response.status(200).json({ data: result });
};

// The project's published India price list: what a seller's backend shows on its pricing page.
export const getPlanPrices = async (request: Request, response: Response): Promise<void> => {
  response.status(200).json({ data: await getPublishedPriceList(request.auth.projectId) });
};
