import type { RequestHandler } from 'express';
import type { LoginInput, SignupInput } from '../schemas/dashboard.schema.js';
import * as authService from '../services/dashboard-auth.service.js';
import { clearCsrfCookie, clearSessionCookie, csrfCookie, sessionCookie } from '../utils/cookies.js';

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
