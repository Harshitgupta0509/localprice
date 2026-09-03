import { Router } from 'express';
import * as quoteController from '../controllers/quote.controller.js';
import { validate } from '../middleware/validate.js';
import { createQuoteSchema, quoteIdParamsSchema } from '../schemas/quote.schema.js';
import { asyncHandler } from '../utils/async-handler.js';
import { requireApiKey } from '../middleware/api-key-auth.js';
import { enforceRateLimit } from '../middleware/rate-limit.js';

export const priceRouter = Router();

priceRouter.use(requireApiKey);
priceRouter.use(enforceRateLimit);

priceRouter.post('/quote', validate(createQuoteSchema, 'body'), asyncHandler(quoteController.createQuote));
priceRouter.get('/quotes/:quoteId', validate(quoteIdParamsSchema, 'params'), asyncHandler(quoteController.getQuote));
priceRouter.post('/quotes/:quoteId/verify', validate(quoteIdParamsSchema, 'params'), asyncHandler(quoteController.verifyQuote));
