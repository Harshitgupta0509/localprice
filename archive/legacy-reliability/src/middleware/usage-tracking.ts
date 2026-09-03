import type { RequestHandler } from 'express';
import type { UsageOperation } from '../services/usage.service.js';
import { recordApiUsage } from '../services/usage.service.js';

export const trackUsage = (operation: UsageOperation): RequestHandler => async (request, _response, next) => {
  try {
    await recordApiUsage(request.auth, operation);
    next();
  } catch (error) {
    next(error);
  }
};
