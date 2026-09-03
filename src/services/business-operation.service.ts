import { createHash } from 'node:crypto';
import { Prisma, type Quote } from '@prisma/client';
import { sqlTable } from '../lib/sql-table.js';
import { prisma } from '../lib/prisma.js';
import { logger } from '../lib/logger.js';
import { ensureRedisConnected } from '../lib/redis.js';
import { env } from '../config/env.js';
import type { AuthContext } from '../types/auth-context.js';
import type { CreateQuoteInput } from '../schemas/quote.schema.js';
import { AppError } from '../utils/app-error.js';
import { fingerprintRequest } from '../utils/request-fingerprint.js';
import { assertApproved, calendarMonthPeriod } from './early-access.service.js';
import { prepareQuote, persistQuote, toQuoteResponse, verifyQuote, type QuoteResponse } from './quote.service.js';

const json = (value: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(value));
type Db = Prisma.TransactionClient;

// Row locks are also used by operator access changes. No FX/network work runs
// while locked. Organization first, then project: one global lock order.
export const lockAccess = async (tx: Db, auth: AuthContext) => {
  await tx.$queryRaw`SELECT "id" FROM ${sqlTable('Organization')} WHERE "id" = ${auth.organizationId}::uuid FOR UPDATE`;
  await tx.$queryRaw`SELECT "id" FROM ${sqlTable('Project')} WHERE "id" = ${auth.projectId}::uuid FOR UPDATE`;
  const project = await tx.project.findFirst({ where: { id: auth.projectId, organizationId: auth.organizationId }, include: { organization: true } });
  if (!project) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Project not found');
  assertApproved(project.organization.accessStatus);
  if (project.status !== 'ACTIVE' || project.disabledByAdmin) throw new AppError(403, 'PROJECT_ARCHIVED', 'Project is archived');
  const key = await tx.apiKey.findFirst({ where: { id: auth.apiKeyId, projectId: auth.projectId, mode: auth.apiMode, status: 'ACTIVE' } });
  if (!key) throw new AppError(401, 'API_KEY_REVOKED', 'API key is no longer active');
  return project;
};

const consumeQuota = async (tx: Db, auth: AuthContext, project: Awaited<ReturnType<typeof lockAccess>>, now: Date) => {
  const period = calendarMonthPeriod(now);
  for (const [scopeKey, limit] of [['organization', project.organization.monthlyRequestLimit], [project.id, project.monthlyRequestLimit]] as const) {
    const record = await tx.quotaPeriod.upsert({
      where: { organizationId_scopeKey_periodStart: { organizationId: auth.organizationId, scopeKey, periodStart: period.periodStart } },
      create: { organizationId: auth.organizationId, scopeKey, ...period }, update: {},
    });
    if (record.used >= limit) throw new AppError(429, 'QUOTA_EXCEEDED', 'Early Access monthly API quota is exhausted', {
      scope: scopeKey === 'organization' ? 'organization' : 'project', limit, used: record.used, remaining: 0,
      resetsAt: period.periodEnd.toISOString(),
    });
    await tx.quotaPeriod.update({ where: { id: record.id }, data: { used: { increment: 1 } } });
  }
};

const recordOperation = (tx: Db, quote: Quote, operation: 'QUOTE_CREATE' | 'QUOTE_VERIFY', now: Date) => tx.businessOperation.create({
  data: { projectId: quote.projectId, quoteId: quote.id, operation, apiMode: quote.apiMode,
    pricingMode: quote.pricingMode, sourceCurrency: quote.sourceCurrency, productType: quote.productType, createdAt: now },
});

type ResponseCache = (key: string, response: unknown) => Promise<void>;
const cacheResponse: ResponseCache = async (key, response) => {
  const client = await ensureRedisConnected();
  await client.set(key, JSON.stringify(response), { EX: env.IDEMPOTENCY_TTL_SECONDS });
};

export class BusinessOperations {
  constructor(private readonly db = prisma, private readonly cache: ResponseCache = cacheResponse) {}

  async create(input: CreateQuoteInput, auth: AuthContext, idempotencyKey?: string) {
    const keyHash = idempotencyKey ? createHash('sha256').update(idempotencyKey).digest('hex') : undefined;
    const identity = keyHash ? { projectId: auth.projectId, apiMode: auth.apiMode, endpoint: 'QUOTE_CREATE', keyHash } : undefined;
    const fingerprint = fingerprintRequest(input);
    // Pre-read avoids FX calls during replay, including when FX is down. Recheck
    // under locks below; uniqueness remains authoritative, never the Redis cache.
    const prior = identity ? await this.db.idempotencyRecord.findUnique({ where: { projectId_apiMode_endpoint_keyHash: identity } }) : null;
    if (prior && prior.fingerprint !== fingerprint) throw new AppError(409, 'IDEMPOTENCY_KEY_CONFLICT', 'Idempotency key was used with a different request');
    const prepared = prior ? null : await prepareQuote(input, auth);
    const result = await this.db.$transaction(async tx => {
      const project = await lockAccess(tx, auth);
      const completed = identity ? await tx.idempotencyRecord.findUnique({ where: { projectId_apiMode_endpoint_keyHash: identity } }) : null;
      if (completed) {
        if (completed.fingerprint !== fingerprint) throw new AppError(409, 'IDEMPOTENCY_KEY_CONFLICT', 'Idempotency key was used with a different request');
        return { quote: completed.response as unknown as QuoteResponse, replayed: true };
      }
      if (!prepared) throw new AppError(503, 'IDEMPOTENCY_RECOVERY_REQUIRED', 'Retry with the same idempotency key');
      const now = new Date();
      await consumeQuota(tx, auth, project, now);
      const quote = await persistQuote(prepared, tx);
      await recordOperation(tx, quote, 'QUOTE_CREATE', now);
      const response = toQuoteResponse(quote, now);
      if (identity) await tx.idempotencyRecord.create({ data: { ...identity, fingerprint, response: json(response) } });
      return { quote: response, replayed: false };
    }, { maxWait: 10_000, timeout: 10_000 });
    // Advisory cache only. A cache failure can never turn a committed success
    // into an API failure or release a durable identity.
    if (identity) void this.cache(`completed:${identity.projectId}:${identity.apiMode}:${identity.keyHash}`, result.quote)
      .catch(() => logger.warn('Completed quote cache write failed; PostgreSQL result retained'));
    return result;
  }

  async verify(quoteId: string, auth: AuthContext) {
    return this.db.$transaction(async tx => {
      const project = await lockAccess(tx, auth);
      const now = new Date();
      const result = await verifyQuote(quoteId, auth, now, tx);
      await consumeQuota(tx, auth, project, now);
      const quote = await tx.quote.findFirstOrThrow({ where: { publicId: quoteId, projectId: auth.projectId, apiMode: auth.apiMode } });
      await tx.quote.updateMany({ where: { id: quote.id, firstVerifiedAt: null }, data: { firstVerifiedAt: now } });
      await recordOperation(tx, quote, 'QUOTE_VERIFY', now);
      return result;
    }, { maxWait: 10_000, timeout: 10_000 });
  }
}

export const businessOperations = new BusinessOperations();
