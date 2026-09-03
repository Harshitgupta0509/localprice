import type { RequestHandler } from 'express';
import { projectRateLimiter } from '../services/rate-limit.service.js';
import { AppError } from '../utils/app-error.js';

export const enforceRateLimit: RequestHandler = async (request, response, next) => {
  try {
    const result = await projectRateLimiter.consume(request.auth);
    response.setHeader('RateLimit-Limit', result.limit.toString());
    response.setHeader('RateLimit-Remaining', result.remaining.toString());
    response.setHeader('RateLimit-Reset', result.resetAt.toString());

    if (result.exceeded) {
      response.setHeader('Retry-After', result.retryAfter.toString());
      return next(new AppError(429, 'RATE_LIMIT_EXCEEDED', 'Rate limit exceeded'));
    }
    next();
  } catch (error) {
    next(error);
  }
};
