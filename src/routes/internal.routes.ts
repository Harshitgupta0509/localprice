import { timingSafeEqual } from 'node:crypto';
import { Router, type RequestHandler } from 'express';
import { env } from '../config/env.js';
import { runRepricingCheck } from '../services/repricing-job.service.js';
import { AppError } from '../utils/app-error.js';
import { asyncHandler } from '../utils/async-handler.js';

export const internalRouter = Router();

// Scheduled jobs. Vercel Cron sends "Authorization: Bearer $CRON_SECRET"; without the secret set, these routes do not exist.
const requireCronSecret: RequestHandler = (request, _response, next) => {
  if (!env.CRON_SECRET) return next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Route not found'));
  const supplied = Buffer.from(request.get('authorization') ?? '');
  const expected = Buffer.from(`Bearer ${env.CRON_SECRET}`);
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return next(new AppError(401, 'UNAUTHORIZED', 'Invalid job credentials'));
  next();
};

internalRouter.get('/repricing-check', requireCronSecret, asyncHandler(async (_request, response) => {
  response.json({ data: await runRepricingCheck() });
}));
