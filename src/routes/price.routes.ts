import { Router } from 'express';
import * as quoteController from '../controllers/quote.controller.js';
import { validate } from '../middleware/validate.js';
import type { RequestHandler } from 'express';
import { createQuoteSchema, quoteIdParamsSchema, verifyQuoteSchema } from '../schemas/quote.schema.js';
import { planQuoteSchema } from '../schemas/strategy.schema.js';
import { asyncHandler } from '../utils/async-handler.js';
import { requireApiKey } from '../middleware/api-key-auth.js';
import { enforceRateLimit } from '../middleware/rate-limit.js';

export const priceRouter = Router();

priceRouter.use(requireApiKey);
priceRouter.use(enforceRateLimit);

// A body with planId quotes a published plan; anything else is an amount-based quote.
const validateQuoteBody: RequestHandler = (request, response, next) => {
  const body = request.body as Record<string, unknown> | undefined;
  const schema = body && typeof body === 'object' && 'planId' in body ? planQuoteSchema : createQuoteSchema;
  return validate(schema, 'body')(request, response, next);
};

// Verify takes an optional body; a bodyless POST is the same as {}.
const validateVerifyBody: RequestHandler = (request, response, next) => {
  if (request.body === undefined || request.body === null) request.body = {};
  return validate(verifyQuoteSchema, 'body')(request, response, next);
};

priceRouter.get('/plans', asyncHandler(quoteController.getPlanPrices));
priceRouter.post('/quote', validateQuoteBody, asyncHandler(quoteController.createQuote));
priceRouter.get('/quotes/:quoteId', validate(quoteIdParamsSchema, 'params'), asyncHandler(quoteController.getQuote));
priceRouter.post('/quotes/:quoteId/verify', validate(quoteIdParamsSchema, 'params'), validateVerifyBody, asyncHandler(quoteController.verifyQuote));
