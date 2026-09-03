import type { RequestHandler } from 'express';
import { dashboardAuthRateLimiter } from '../services/dashboard-auth-rate-limit.service.js';
import { env } from '../config/env.js';

export const enforceDashboardAuthRateLimit: RequestHandler = async (request, response, next) => {
  try {
    const email = typeof request.body?.email === 'string' ? request.body.email.trim().toLowerCase() : '';
    const result = await dashboardAuthRateLimiter.consume(`${request.ip}:${email}`);
    response.setHeader('RateLimit-Limit', String(env.DASHBOARD_AUTH_RATE_LIMIT_REQUESTS));
    response.setHeader('RateLimit-Remaining', String(Math.max(0, env.DASHBOARD_AUTH_RATE_LIMIT_REQUESTS - result.count)));
    response.setHeader('RateLimit-Reset', String(Math.ceil(Date.now() / 1000) + result.ttl));
    next();
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'details' in error) {
      const retryAfter = (error as { details?: { retryAfter?: number } }).details?.retryAfter;
      if (retryAfter) response.setHeader('Retry-After', String(retryAfter));
    }
    next(error);
  }
};
