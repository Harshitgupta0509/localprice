import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  FX_API_BASE_URL: z.url().default('https://api.frankfurter.dev'),
  FX_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(500).max(30_000).default(5_000),
  FX_RETRY_COUNT: z.coerce.number().int().min(0).max(3).default(2),
  FX_RETRY_BASE_DELAY_MS: z.coerce.number().int().min(1).max(2_000).default(100),
  FX_CACHE_TTL_SECONDS: z.coerce.number().int().min(60).max(86_400).default(3_600),
  REDIS_URL: z.string().min(1, 'REDIS_URL is required'),
  REDIS_CONNECT_TIMEOUT_MS: z.coerce.number().int().min(500).max(30_000).default(5_000),
  IDEMPOTENCY_TTL_SECONDS: z.coerce.number().int().min(60).max(604_800).default(86_400),
  RATE_LIMIT_REQUESTS: z.coerce.number().int().min(1).max(100_000).default(30),
  RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().min(1).max(86_400).default(60),
  REQUEST_BODY_LIMIT: z.string().regex(/^\d+(?:b|kb|mb)$/i).default('16kb'),
  CORS_ALLOWED_ORIGINS: z.string().default(''),
  DASHBOARD_ORIGIN: z.url().default('http://localhost:5173'),
  DASHBOARD_SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(168),
  DASHBOARD_SESSION_COOKIE_NAME: z.string().regex(/^[A-Za-z0-9_-]+$/).default('localprice_session'),
  DASHBOARD_AUTH_RATE_LIMIT_REQUESTS: z.coerce.number().int().min(1).max(1_000).default(10),
  DASHBOARD_AUTH_RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().min(60).max(86_400).default(300),
  PLATFORM_ADMIN_EMAILS: z.string().default('').transform((value) => [...new Set(value.split(',').map((email) => email.trim().toLowerCase()).filter(Boolean))]),
  API_DOCS_ENABLED: z.enum(['true', 'false']).optional().transform((value) => value === undefined ? undefined : value === 'true'),
  TRUST_PROXY: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  QUOTE_TTL_MINUTES: z.coerce.number().int().min(1).max(1_440).default(30),
  EARLY_ACCESS_MONTHLY_REQUEST_LIMIT: z.coerce.number().int().min(1).max(10_000_000).default(1_000),
  // Optional: without both, quota notices are logged instead of emailed.
  RESEND_API_KEY: z.string().optional().transform((value) => value || undefined),
  EMAIL_FROM: z.string().optional().transform((value) => value || undefined),
  // Optional: both enable "Continue with Google" on the dashboard login and sign-up pages.
  GOOGLE_CLIENT_ID: z.string().optional().transform((value) => value || undefined),
  GOOGLE_CLIENT_SECRET: z.string().optional().transform((value) => value || undefined),
  // Optional: enables /v1/internal/* scheduled jobs (Vercel Cron sends it as a Bearer token).
  CRON_SECRET: z.string().optional().transform((value) => value || undefined)
    .refine((value) => value === undefined || value.length >= 32, 'CRON_SECRET must be at least 32 characters'),
}).superRefine((value, context) => {
  if (value.NODE_ENV !== 'production') return;
  const requireHttps = (name: 'DASHBOARD_ORIGIN', candidate: string) => {
    if (!candidate.startsWith('https://')) context.addIssue({ code: 'custom', path: [name], message: `${name} must use HTTPS in production` });
  };
  requireHttps('DASHBOARD_ORIGIN', value.DASHBOARD_ORIGIN);
  if (!value.REDIS_URL.startsWith('rediss://')) context.addIssue({ code: 'custom', path: ['REDIS_URL'], message: 'REDIS_URL must use TLS (rediss://) in production' });
});

const result = envSchema.safeParse(process.env);

if (!result.success) {
  throw new Error(`Invalid environment configuration: ${z.prettifyError(result.error)}`);
}

export const env = result.data;

export const apiDocsEnabled = env.API_DOCS_ENABLED ?? env.NODE_ENV !== 'production';
export const isPlatformAdminEmail = (email: string): boolean => env.PLATFORM_ADMIN_EMAILS.includes(email.trim().toLowerCase());
