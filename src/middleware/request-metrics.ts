import { createHash } from 'node:crypto';
import type { RequestHandler } from 'express';
import { prisma } from '../lib/prisma.js';
const pendingMetrics = new Set<Promise<unknown>>();
export const flushRequestMetrics = async () => { await Promise.allSettled([...pendingMetrics]); };

export const classifyOutcome = (status: number, code?: string, replayed = false): string => {
  if (status < 400) return replayed ? 'REPLAY' : 'SUCCESS';
  if (status === 401) return 'AUTH_FAILURE';
  if (code === 'QUOTA_EXCEEDED') return 'QUOTA_EXCEEDED';
  if (status === 429) return 'RATE_LIMIT';
  if (code === 'QUOTE_EXPIRED') return 'QUOTE_EXPIRED';
  if (code?.startsWith('FX_')) return 'FX_FAILURE';
  if (status === 400 || status === 413 || status === 422) return 'VALIDATION_FAILURE';
  if (status >= 500) return 'SERVER_ERROR';
  return 'ACCESS_OR_RESOURCE_ERROR';
};

// HTTP outcome metrics are best effort and cannot fail an already committed
// operation. BusinessOperation is the durable authoritative success ledger.
export const requestMetrics: RequestHandler = (request, response, next) => {
  const start = performance.now();
  const path = request.path;
  const operation = path === '/quote' ? 'QUOTE_CREATE' : path.endsWith('/verify') ? 'QUOTE_VERIFY' : path.startsWith('/quotes/') ? 'QUOTE_RETRIEVE' : 'OTHER';
  response.once('finish', () => {
    const date = new Date(); date.setUTCHours(0, 0, 0, 0);
    const auth = request.auth;
    const outcome = classifyOutcome(response.statusCode, response.locals.errorCode, response.locals.idempotencyReplayed);
    const dimensions = { date, organizationId: auth?.organizationId ?? null, projectId: auth?.projectId ?? null,
      apiMode: auth?.apiMode ?? 'UNKNOWN', operation, outcome };
    const bucketKey = createHash('sha256').update(JSON.stringify(dimensions)).digest('hex');
    const latency = performance.now() - start;
    const write = prisma.requestMetricDaily.upsert({ where: { bucketKey },
      create: { bucketKey, ...dimensions, count: 1, latencyMsSum: latency },
      update: { count: { increment: 1 }, latencyMsSum: { increment: latency } },
    }).catch(() => request.log.warn({ operation, outcome }, 'Request metric unavailable; business ledger retained'));
    pendingMetrics.add(write);
    void write.finally(() => pendingMetrics.delete(write));
  });
  next();
};
