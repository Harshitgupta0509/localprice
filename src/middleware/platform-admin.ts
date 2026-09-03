import type { RequestHandler } from 'express';
import { isPlatformAdminEmail } from '../config/env.js';
import { AppError } from '../utils/app-error.js';

// Organization ownership never grants platform-wide access.
export const requirePlatformAdmin: RequestHandler = (request, _response, next) => {
  if (!isPlatformAdminEmail(request.dashboardAuth.email)) {
    return next(new AppError(403, 'PLATFORM_ADMIN_REQUIRED', 'Platform administrator access is required'));
  }
  next();
};
