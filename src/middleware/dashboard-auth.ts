import type { RequestHandler } from 'express';
import { env } from '../config/env.js';
import { safeTokenMatches } from '../domain/auth/dashboard-credentials.js';
import { authenticateSession } from '../services/dashboard-auth.service.js';
import { AppError } from '../utils/app-error.js';
import { parseCookies } from '../utils/cookies.js';

export const requireDashboardSession: RequestHandler = async (request, _response, next) => {
  try {
    const token = parseCookies(request.get('cookie'))[env.DASHBOARD_SESSION_COOKIE_NAME];
    if (!token) return next(new AppError(401, 'DASHBOARD_AUTH_REQUIRED', 'Dashboard session is required'));
    request.dashboardAuth = await authenticateSession(token);
    request.log = request.log.child({ dashboardUserId: request.dashboardAuth.userId });
    next();
  } catch (error) {
    next(error);
  }
};

export const requireCsrf: RequestHandler = (request, _response, next) => {
  const token = request.get('x-csrf-token');
  if (!token || !safeTokenMatches(token, request.dashboardAuth.csrfHash)) {
    return next(new AppError(403, 'CSRF_VALIDATION_FAILED', 'CSRF token is missing or invalid'));
  }
  next();
};
