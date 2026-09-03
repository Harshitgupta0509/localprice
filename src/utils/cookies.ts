import { env } from '../config/env.js';

export const parseCookies = (header: string | undefined): Record<string, string> => {
  if (!header) return {};
  return Object.fromEntries(header.split(';').flatMap((entry) => {
    const separator = entry.indexOf('=');
    if (separator < 1) return [];
    const name = entry.slice(0, separator).trim();
    const value = entry.slice(separator + 1).trim();
    try {
      return [[name, decodeURIComponent(value)]];
    } catch {
      return [];
    }
  }));
};

export const sessionCookie = (token: string, maxAgeSeconds: number): string => [
  `${env.DASHBOARD_SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
  'Path=/',
  'HttpOnly',
  'SameSite=Lax',
  `Max-Age=${maxAgeSeconds}`,
  ...(env.NODE_ENV === 'production' ? ['Secure'] : []),
].join('; ');

export const csrfCookie = (token: string, maxAgeSeconds: number): string => [
  `localprice_csrf=${encodeURIComponent(token)}`,
  'Path=/',
  'SameSite=Lax',
  `Max-Age=${maxAgeSeconds}`,
  ...(env.NODE_ENV === 'production' ? ['Secure'] : []),
].join('; ');

export const clearSessionCookie = (): string => [
  `${env.DASHBOARD_SESSION_COOKIE_NAME}=`,
  'Path=/',
  'HttpOnly',
  'SameSite=Lax',
  'Max-Age=0',
  ...(env.NODE_ENV === 'production' ? ['Secure'] : []),
].join('; ');

export const clearCsrfCookie = (): string => [
  'localprice_csrf=',
  'Path=/',
  'SameSite=Lax',
  'Max-Age=0',
  ...(env.NODE_ENV === 'production' ? ['Secure'] : []),
].join('; ');
