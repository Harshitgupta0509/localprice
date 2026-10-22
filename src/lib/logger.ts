import pino, { type DestinationStream } from 'pino';
import { env } from '../config/env.js';

export const SENSITIVE_LOG_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers.set-cookie',
  'res.headers.set-cookie',
  'headers.authorization',
  'headers.cookie',
  'headers.set-cookie',
  'authorization',
  'cookie',
  'set-cookie',
  'password',
  '*.password',
  'token',
  '*.token',
  'secret',
  '*.secret',
  'apiKey',
  '*.apiKey',
  'DATABASE_URL',
  'REDIS_URL',
  'RESEND_API_KEY',
  'BILLING_PROVIDER_SECRET_KEY',
  'BILLING_WEBHOOK_SECRET',
  'req.headers.stripe-signature',
  'headers.stripe-signature',
] as const;

const loggerOptions = {
  level: env.NODE_ENV === 'test' ? 'silent' : env.NODE_ENV === 'production' ? 'info' : 'debug',
  base: { service: 'localprice-api' },
  redact: {
    paths: [...SENSITIVE_LOG_PATHS],
    censor: '[REDACTED]',
  },
};

export const createLogger = (destination?: DestinationStream) =>
  pino({ ...loggerOptions, level: destination ? 'info' : loggerOptions.level }, destination);

export const logger = createLogger();
