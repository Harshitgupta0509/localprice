import type { RequestHandler } from 'express';
import type { LoginInput, SignupInput } from '../schemas/dashboard.schema.js';
import * as authService from '../services/dashboard-auth.service.js';
import { z } from 'zod';
import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';
import * as google from '../services/google-auth.service.js';
import { AppError } from '../utils/app-error.js';
import { clearCsrfCookie, clearSessionCookie, csrfCookie, parseCookies, sessionCookie } from '../utils/cookies.js';

export const signup: RequestHandler = async (request, response) => {
  const result = await authService.signup(request.body as SignupInput);
  response.setHeader('Set-Cookie', [
    sessionCookie(result.session.sessionToken, result.session.maxAgeSeconds),
    csrfCookie(result.session.csrfToken, result.session.maxAgeSeconds),
  ]);
  response.status(201).json({ data: result.response });
};

export const login: RequestHandler = async (request, response) => {
  const result = await authService.login(request.body as LoginInput);
  response.setHeader('Set-Cookie', [
    sessionCookie(result.session.sessionToken, result.session.maxAgeSeconds),
    csrfCookie(result.session.csrfToken, result.session.maxAgeSeconds),
  ]);
  response.status(200).json({ data: result.response });
};

export const ownerLogin: RequestHandler = async (request, response) => {
  const result = await authService.ownerLogin(request.body as LoginInput);
  response.setHeader('Set-Cookie', [
    sessionCookie(result.session.sessionToken, result.session.maxAgeSeconds),
    csrfCookie(result.session.csrfToken, result.session.maxAgeSeconds),
  ]);
  response.status(200).json({ data: result.response });
};

export const currentSession: RequestHandler = async (request, response) => {
  const data = await authService.getCurrentSession(request.dashboardAuth.userId);
  response.status(200).json({ data: { ...data, csrfToken: undefined, expiresAt: request.dashboardAuth.expiresAt.toISOString() } });
};

export const logout: RequestHandler = async (request, response) => {
  await authService.logout(request.dashboardAuth.sessionId);
  response.setHeader('Set-Cookie', [clearSessionCookie(), clearCsrfCookie()]);
  response.status(204).send();
};

const oauthCookie = (value: string, maxAgeSeconds: number): string => [
  `${google.OAUTH_COOKIE}=${value}`,
  'Path=/v1/dashboard/auth/google',
  'HttpOnly',
  'SameSite=Lax',
  `Max-Age=${maxAgeSeconds}`,
  ...(env.NODE_ENV === 'production' ? ['Secure'] : []),
].join('; ');

const googleStartQuery = z.object({
  intent: z.enum(['login', 'signup']).default('login'),
  workspace: z.string().trim().min(2).max(160).optional(),
});

// Browser navigation, not fetch: every outcome is a redirect back to the dashboard.
export const googleStart: RequestHandler = (request, response) => {
  const parsed = googleStartQuery.safeParse(request.query);
  const intent = parsed.success ? parsed.data.intent : 'login';
  if (!parsed.success || (intent === 'signup' && !parsed.data.workspace)) {
    response.redirect(303, `/${intent === 'signup' ? 'signup' : 'login'}?google=WORKSPACE_NAME_REQUIRED`);
    return;
  }
  try {
    const { url, cookieValue } = google.startGoogleLogin(intent, parsed.data.workspace);
    response.setHeader('Set-Cookie', oauthCookie(cookieValue, google.OAUTH_COOKIE_SECONDS));
    response.redirect(303, url);
  } catch (error) {
    response.redirect(303, `/${intent}?google=${error instanceof AppError ? error.code : 'GOOGLE_LOGIN_FAILED'}`);
  }
};

export const googleCallback: RequestHandler = async (request, response) => {
  const saved = google.decodeState(parseCookies(request.headers.cookie)[google.OAUTH_COOKIE]);
  const back = saved?.intent === 'signup' ? '/signup' : '/login';
  try {
    const profile = await google.finishGoogleLogin(request.query, saved);
    const { session } = await google.signInWithGoogle(profile, saved!);
    response.setHeader('Set-Cookie', [
      oauthCookie('', 0),
      sessionCookie(session.sessionToken, session.maxAgeSeconds),
      csrfCookie(session.csrfToken, session.maxAgeSeconds),
    ]);
    response.redirect(303, '/app');
  } catch (error) {
    if (!(error instanceof AppError)) logger.error({ err: error }, 'Google sign-in failed');
    response.setHeader('Set-Cookie', oauthCookie('', 0));
    response.redirect(303, `${back}?google=${error instanceof AppError ? error.code : 'GOOGLE_LOGIN_FAILED'}`);
  }
};

export const googleStatus: RequestHandler = (_request, response) => {
  response.status(200).json({ data: { enabled: google.googleEnabled() } });
};
