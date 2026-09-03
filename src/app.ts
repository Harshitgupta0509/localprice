import express from 'express';
import { pinoHttp } from 'pino-http';
import helmet from 'helmet';
import cors from 'cors';
import { apiDocsEnabled, env } from './config/env.js';
import { errorHandler } from './middleware/error-handler.js';
import { notFoundHandler } from './middleware/not-found.js';
import { logger } from './lib/logger.js';
import { healthRouter } from './routes/health.routes.js';
import { priceRouter } from './routes/price.routes.js';
import { readinessRouter } from './routes/readiness.routes.js';
import { resolveRequestId } from './utils/request-id.js';
import { AppError } from './utils/app-error.js';
import { dashboardRouter } from './routes/dashboard.routes.js';
import { docsRouter } from './routes/docs.routes.js';
import { requestMetrics } from './middleware/request-metrics.js';

export const createApp = () => {
  const app = express();
  const allowedOrigins = new Set(
    env.CORS_ALLOWED_ORIGINS.split(',').map((origin) => origin.trim()).filter(Boolean),
  );
  allowedOrigins.add(env.DASHBOARD_ORIGIN);

  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY);
  app.use(pinoHttp({
    logger,
    genReqId: (request, response) => {
      const supplied = typeof request.headers['x-request-id'] === 'string'
        ? request.headers['x-request-id']
        : undefined;
      const requestId = resolveRequestId(supplied);
      response.setHeader('X-Request-Id', requestId);
      return requestId;
    },
  }));
  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.has(origin)) return callback(null, true);
      return callback(new AppError(403, 'CORS_ORIGIN_DENIED', 'Browser origin is not allowed'));
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Authorization', 'Content-Type', 'Idempotency-Key', 'X-Request-Id', 'X-CSRF-Token'],
    exposedHeaders: [
      'X-Request-Id',
      'RateLimit-Limit',
      'RateLimit-Remaining',
      'RateLimit-Reset',
      'Retry-After',
      'Idempotency-Replayed',
    ],
    maxAge: 600,
    credentials: true,
  }));
  app.use('/v1/prices', requestMetrics);
  app.use(express.json({ limit: env.REQUEST_BODY_LIMIT }));

  app.use('/health', healthRouter);
  app.use('/ready', readinessRouter);
  if (apiDocsEnabled) app.use('/docs', docsRouter);
  app.use('/v1/prices', priceRouter);
  app.use('/v1/dashboard', dashboardRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
};
