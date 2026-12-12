import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../utils/app-error.js';
import { createSession } from './dashboard-auth.service.js';
import { defaultQuota } from './early-access.service.js';

// "Continue with Google" for the seller dashboard (OpenID Connect authorization-code flow with PKCE).
// Google only ever talks to our server: the browser carries a one-time state, never a token.

const AUTHORIZE_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);
export const OAUTH_COOKIE = 'localprice_google_oauth';
export const OAUTH_COOKIE_SECONDS = 10 * 60;

export type GoogleIntent = 'login' | 'signup';
export type OAuthState = { state: string; nonce: string; verifier: string; intent: GoogleIntent; workspace?: string };
export type GoogleProfile = { sub: string; email: string; name: string };

export const googleEnabled = () => Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
export const redirectUri = () => `${env.DASHBOARD_ORIGIN.replace(/\/$/, '')}/v1/dashboard/auth/google/callback`;

const token = () => randomBytes(32).toString('base64url');
const sameText = (left: string, right: string) => {
  const a = Buffer.from(left); const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
};

export const encodeState = (value: OAuthState) => Buffer.from(JSON.stringify(value)).toString('base64url');
export const decodeState = (raw: string | undefined): OAuthState | null => {
  if (!raw) return null;
  try {
    const value = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as OAuthState;
    if (typeof value.state !== 'string' || typeof value.nonce !== 'string' || typeof value.verifier !== 'string') return null;
    if (value.intent !== 'login' && value.intent !== 'signup') return null;
    return value;
  } catch {
    return null;
  }
};

export const startGoogleLogin = (intent: GoogleIntent, workspace?: string) => {
  if (!googleEnabled()) throw new AppError(404, 'GOOGLE_LOGIN_DISABLED', 'Google sign-in is not available');
  const state: OAuthState = { state: token(), nonce: token(), verifier: token(), intent, ...(workspace ? { workspace } : {}) };
  const url = new URL(AUTHORIZE_URL);
  url.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID!,
    redirect_uri: redirectUri(),
    response_type: 'code',
    scope: 'openid email profile',
    state: state.state,
    nonce: state.nonce,
    code_challenge: createHash('sha256').update(state.verifier).digest('base64url'),
    code_challenge_method: 'S256',
    prompt: 'select_account',
  }).toString();
  return { url: url.toString(), cookieValue: encodeState(state) };
};

const decodeIdToken = (idToken: string): Record<string, unknown> => {
  const payload = idToken.split('.')[1];
  if (!payload) throw new AppError(401, 'GOOGLE_LOGIN_FAILED', 'Google sign-in failed');
  return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Record<string, unknown>;
};

export type TokenExchange = (body: URLSearchParams) => Promise<{ id_token?: string }>;
const exchangeWithGoogle: TokenExchange = async (body) => {
  const response = await fetch(TOKEN_URL, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body, signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new AppError(401, 'GOOGLE_LOGIN_FAILED', 'Google sign-in failed');
  return response.json() as Promise<{ id_token?: string }>;
};

// The ID token comes straight from Google's token endpoint over TLS, so OIDC Core 3.1.3.7 lets us
// rely on it without re-checking the signature; we still check issuer, audience, expiry and nonce.
export const finishGoogleLogin = async (
  query: { code?: unknown; state?: unknown; error?: unknown },
  saved: OAuthState | null,
  exchange: TokenExchange = exchangeWithGoogle,
  now = new Date(),
): Promise<GoogleProfile> => {
  if (!googleEnabled()) throw new AppError(404, 'GOOGLE_LOGIN_DISABLED', 'Google sign-in is not available');
  if (typeof query.error === 'string') throw new AppError(401, 'GOOGLE_LOGIN_CANCELLED', 'Google sign-in was cancelled');
  if (!saved || typeof query.state !== 'string' || !sameText(query.state, saved.state) || typeof query.code !== 'string') {
    throw new AppError(401, 'GOOGLE_LOGIN_EXPIRED', 'Google sign-in expired. Please try again.');
  }
  const result = await exchange(new URLSearchParams({
    code: query.code, client_id: env.GOOGLE_CLIENT_ID!, client_secret: env.GOOGLE_CLIENT_SECRET!,
    redirect_uri: redirectUri(), grant_type: 'authorization_code', code_verifier: saved.verifier,
  }));
  if (!result.id_token) throw new AppError(401, 'GOOGLE_LOGIN_FAILED', 'Google sign-in failed');
  const claims = decodeIdToken(result.id_token);
  const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!ISSUERS.has(String(claims.iss)) || !audience.includes(env.GOOGLE_CLIENT_ID)
    || typeof claims.exp !== 'number' || claims.exp * 1000 <= now.getTime()
    || typeof claims.nonce !== 'string' || !sameText(claims.nonce, saved.nonce)
    || typeof claims.sub !== 'string' || typeof claims.email !== 'string') {
    throw new AppError(401, 'GOOGLE_LOGIN_FAILED', 'Google sign-in failed');
  }
  if (claims.email_verified !== true) throw new AppError(403, 'GOOGLE_EMAIL_UNVERIFIED', 'Your Google email is not verified');
  const email = claims.email.trim().toLowerCase();
  const name = typeof claims.name === 'string' && claims.name.trim().length >= 2 ? claims.name.trim().slice(0, 120) : email.split('@')[0]!.slice(0, 120);
  return { sub: claims.sub, email, name };
};

// Finds the account for a Google profile: by Google ID, then by verified email (linking it once).
// Sign-up creates a PENDING workspace exactly like the email form; sign-in never creates accounts.
export const signInWithGoogle = async (profile: GoogleProfile, saved: OAuthState) => {
  let user = await prisma.user.findUnique({ where: { googleSub: profile.sub } })
    ?? await prisma.user.findUnique({ where: { email: profile.email } });
  if (user && user.googleSub !== profile.sub) {
    if (user.googleSub) throw new AppError(409, 'GOOGLE_ACCOUNT_MISMATCH', 'This email is linked to a different Google account');
    user = await prisma.user.update({ where: { id: user.id }, data: { googleSub: profile.sub } });
  }
  let created = false;
  if (!user) {
    if (saved.intent !== 'signup') throw new AppError(404, 'GOOGLE_NO_ACCOUNT', 'No LocalPrice account uses this Google email yet');
    if (!saved.workspace) throw new AppError(400, 'WORKSPACE_NAME_REQUIRED', 'Enter your company or product name first');
    try {
      user = await prisma.$transaction(async (transaction) => {
        const createdUser = await transaction.user.create({ data: { email: profile.email, name: profile.name, googleSub: profile.sub } });
        const organization = await transaction.organization.create({ data: {
          name: saved.workspace!, accessStatus: 'PENDING', monthlyRequestLimit: defaultQuota(),
        } });
        await transaction.organizationMembership.create({ data: { userId: createdUser.id, organizationId: organization.id, role: 'OWNER' } });
        return createdUser;
      });
      created = true;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new AppError(409, 'EMAIL_ALREADY_REGISTERED', 'An account with this email already exists');
      }
      throw error;
    }
  }
  const session = await createSession(user.id);
  return { session, created };
};
