import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { PrismaClient } from '@prisma/client';
import { Decimal } from 'decimal.js';
import request from 'supertest';
import { beforeAll, afterAll, describe, it, expect, vi } from 'vitest';

// Opt-in only: creates and drops an isolated schema, never migrates public.
const schema = `lp_ea_test_${randomUUID().replaceAll('-', '')}`;
let admin: PrismaClient;
let db: PrismaClient;
let service: typeof import('../src/services/business-operation.service.js');
let access: typeof import('../src/services/access-admin.service.js');
let organizations: typeof import('../src/services/organization.service.js');
let keys: typeof import('../src/services/api-key.service.js');
let quota: typeof import('../src/services/early-access.service.js');
let app: ReturnType<typeof import('../src/app.js').createApp>;
let metrics: typeof import('../src/middleware/request-metrics.js');
let cache: typeof import('../src/lib/redis.js');
const input = { amount: 49, currency: 'USD' as const, targetMarket: 'IN' as const, productType: 'saas' as const, pricingMode: 'localized' as const };

beforeAll(async () => {
  if (process.env.ALLOW_ISOLATED_DB_TESTS !== 'true') throw new Error('Explicit ALLOW_ISOLATED_DB_TESTS=true is required');
  const url = new URL(process.env.DATABASE_URL!);
  admin = new PrismaClient({ datasourceUrl: url.toString() });
  if (!/^lp_ea_test_[a-f0-9]{32}$/.test(schema)) throw new Error('Unsafe test schema');
  await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
  url.searchParams.set('schema', schema);
  process.env.DATABASE_URL = url.toString(); process.env.NODE_ENV = 'test';
  process.env.REDIS_URL = 'redis://127.0.0.1:6398';
  process.env.REDIS_CONNECT_TIMEOUT_MS = '500';
  // Each run owns a unique schema. Avoid a database-wide advisory lock through
  // the transaction pooler ONLY for this isolated test migration, never releases.
  execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], {
    env: { ...process.env, PRISMA_SCHEMA_DISABLE_ADVISORY_LOCK: '1' }, stdio: 'pipe', timeout: 90_000,
  });
  db = (await import('../src/lib/prisma.js')).prisma;
  const fx = (await import('../src/services/fx/cached-fx.provider.js')).fxProvider;
  vi.spyOn(fx, 'getRate').mockImplementation(async currency => ({ sourceCurrency: currency, targetCurrency: 'INR', rate: new Decimal(currency === 'INR' ? 1 : 87.75), provider: 'integration-fixture', asOf: new Date() }));
  vi.spyOn((await import('../src/services/rate-limit.service.js')).projectRateLimiter, 'consume').mockResolvedValue({ exceeded: false, limit: 100, remaining: 99, resetAt: 1234, retryAfter: 60 });
  vi.spyOn((await import('../src/services/dashboard-auth-rate-limit.service.js')).dashboardAuthRateLimiter, 'consume').mockResolvedValue({ count: 1, ttl: 60 });
  service = await import('../src/services/business-operation.service.js'); access = await import('../src/services/access-admin.service.js');
  organizations = await import('../src/services/organization.service.js'); keys = await import('../src/services/api-key.service.js');
  quota = await import('../src/services/early-access.service.js'); metrics = await import('../src/middleware/request-metrics.js');
  cache = await import('../src/lib/redis.js'); app = (await import('../src/app.js')).createApp();
});

afterAll(async () => {
  if (metrics) await metrics.flushRequestMetrics();
  if (cache) await cache.disconnectRedis();
  if (db) await db.$disconnect();
  if (admin && /^lp_ea_test_[a-f0-9]{32}$/.test(schema)) {
    await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await admin.$disconnect();
  }
});

const fixture = async (limit = 10000) => {
  const org = await organizations.createOrganization('Isolated Early Access test');
  const project = await organizations.createProject(org.id, 'Test product');
  await access.setAccess(org.id, 'APPROVED', 'integration-test');
  await access.setQuota(org.id, limit, 'integration-test');
  const key = await keys.createApiKey(project.id, 'TEST');
  const auth = await keys.authenticateApiKey(key.key);
  return { org, project, key, auth, ops: new service.BusinessOperations(db, async () => {}) };
};

describe('Early Access on real isolated PostgreSQL', () => {
  it('migrates safely and makes organizations pending with finite quotas and no subscription', async () => {
    const org = await organizations.createOrganization('Pending');
    const project = await organizations.createProject(org.id, 'Pending project');
    expect(org.accessStatus).toBe('PENDING'); expect(org.monthlyRequestLimit).toBe(10000);
    expect(project.monthlyRequestLimit).toBe(10000);
    expect(await db.subscription.count({ where: { organizationId: org.id } })).toBe(0);
    await expect(keys.createApiKey(project.id, 'TEST')).rejects.toMatchObject({ code: 'EARLY_ACCESS_REQUIRED' });
    await expect(keys.createApiKey(project.id, 'LIVE')).rejects.toMatchObject({ code: 'EARLY_ACCESS_REQUIRED' });
  });

  it('requires operator approval after signup; organization owners cannot self-approve', async () => {
    const agent = request.agent(app);
    const signup = await agent.post('/v1/dashboard/auth/signup').send({ name: 'Early User', organizationName: 'Pending customer', email: `${randomUUID()}@example.test`, password: 'correct horse battery staple' });
    expect(signup.status).toBe(201);
    const org = signup.body.data.memberships[0].organization;
    expect(org.accessStatus).toBe('PENDING');
    const csrf = signup.body.data.csrfToken;
    expect((await agent.patch(`/v1/dashboard/organizations/${org.id}`).set('X-CSRF-Token', csrf).send({ accessStatus: 'APPROVED' })).status).toBe(400);
    const project = await agent.post(`/v1/dashboard/organizations/${org.id}/projects`).set('X-CSRF-Token', csrf).send({ name: 'Product' });
    const path = `/v1/dashboard/organizations/${org.id}/projects/${project.body.data.id}/api-keys`;
    expect((await agent.post(path).set('X-CSRF-Token', csrf).send({ mode: 'TEST' })).status).toBe(403);
    await access.setAccess(org.id, 'APPROVED', 'integration-test');
    expect((await agent.post(path).set('X-CSRF-Token', csrf).send({ mode: 'TEST' })).status).toBe(201);
    const q = await agent.get(`/v1/dashboard/organizations/${org.id}/quota`);
    expect(q.body.data.organization.remaining).toBe(10000);
    const feedback = await agent.post(`/v1/dashboard/organizations/${org.id}/feedback`).set('X-CSRF-Token', csrf).send({ rating: 'USEFUL', comment: 'Useful API' });
    expect(feedback.status).toBe(201);
  });

  it('approved accounts create and verify without subscriptions; quota is durable and bounded', async () => {
    const f = await fixture(2);
    const created = await f.ops.create(input, f.auth);
    await f.ops.verify(created.quote.quoteId, f.auth);
    expect((await quota.getQuota(f.org.id)).organization).toEqual({ limit: 2, used: 2, remaining: 0 });
    await expect(f.ops.create(input, f.auth)).rejects.toMatchObject({ code: 'QUOTA_EXCEEDED', statusCode: 429 });
    expect(await db.quote.count({ where: { projectId: f.project.id } })).toBe(1);
    expect(await db.businessOperation.count({ where: { projectId: f.project.id } })).toBe(2);
  });

  it('DB commit + Redis finalization failure + retry recovers original quote once', async () => {
    const f = await fixture(1); const cacheWrite = vi.fn(async () => { throw new Error('Redis finalization failed'); });
    const ops = new service.BusinessOperations(db, cacheWrite);
    const first = await ops.create(input, f.auth, 'same-logical-request');
    const recovered = await new service.BusinessOperations(db, cacheWrite).create(input, f.auth, 'same-logical-request');
    expect(recovered.replayed).toBe(true); expect(recovered.quote.quoteId).toBe(first.quote.quoteId);
    expect(await db.quote.count({ where: { projectId: f.project.id } })).toBe(1);
    expect(await db.businessOperation.count({ where: { projectId: f.project.id } })).toBe(1);
    expect((await quota.getQuota(f.org.id)).organization.used).toBe(1);
    expect(cacheWrite).toHaveBeenCalled();
  });

  it('concurrent identical requests produce one quote and one quota operation', async () => {
    const f = await fixture(1);
    const results = await Promise.all(Array.from({ length: 5 }, () => f.ops.create(input, f.auth, 'concurrent')));
    expect(new Set(results.map(r => r.quote.quoteId)).size).toBe(1);
    expect(results.filter(r => !r.replayed)).toHaveLength(1);
    expect((await quota.getQuota(f.org.id)).organization.used).toBe(1);
  });

  it('conflicts on changed amount or pricing mode, but isolates project and TEST/LIVE identity', async () => {
    const f = await fixture(); await f.ops.create(input, f.auth, 'identity');
    await expect(f.ops.create({ ...input, amount: 99 }, f.auth, 'identity')).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_CONFLICT' });
    await expect(f.ops.create({ ...input, pricingMode: 'fx' }, f.auth, 'identity')).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_CONFLICT' });
    const other = await fixture(); expect((await other.ops.create(input, other.auth, 'identity')).replayed).toBe(false);
    const live = await keys.createApiKey(f.project.id, 'LIVE');
    expect((await f.ops.create(input, await keys.authenticateApiKey(live.key), 'identity')).replayed).toBe(false);
    expect((await quota.getQuota(f.org.id)).organization.used).toBe(2);
  });

  it('simultaneous different requests cannot overshoot organization or project quotas', async () => {
    const f = await fixture(2); await access.setQuota(f.org.id, 1, 'integration-test', f.project.id);
    const results = await Promise.allSettled([f.ops.create(input, f.auth), f.ops.create(input, f.auth)]);
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    expect((await quota.getQuota(f.org.id)).organization.used).toBe(1);
    const other = await fixture(1); await other.ops.create(input, other.auth);
    expect((await quota.getQuota(other.org.id)).organization.used).toBe(1);
  });

  it('changing quota applies immediately without resetting usage; new UTC month is separate', async () => {
    const f = await fixture(2); await f.ops.create(input, f.auth);
    await access.setQuota(f.org.id, 1, 'integration-test');
    await expect(f.ops.create(input, f.auth)).rejects.toMatchObject({ code: 'QUOTA_EXCEEDED' });
    await access.setQuota(f.org.id, 3, 'integration-test'); await f.ops.create(input, f.auth);
    const next = new Date(); next.setUTCDate(1); next.setUTCMonth(next.getUTCMonth() + 1);
    expect((await quota.getQuota(f.org.id, next)).organization).toEqual({ limit: 3, used: 0, remaining: 3 });
  });

  it('disable/revoke blocks use, key creation and durable replay; revoked keys stay revoked after approval', async () => {
    const f = await fixture(); await f.ops.create(input, f.auth, 'replay');
    await access.setAccess(f.org.id, 'DISABLED', 'integration-test');
    await expect(keys.authenticateApiKey(f.key.key)).rejects.toMatchObject({ code: 'EARLY_ACCESS_REQUIRED' });
    await expect(f.ops.create(input, f.auth, 'replay')).rejects.toMatchObject({ code: 'EARLY_ACCESS_REQUIRED' });
    await expect(keys.createApiKey(f.project.id, 'TEST')).rejects.toMatchObject({ code: 'EARLY_ACCESS_REQUIRED' });
    await access.setAccess(f.org.id, 'REVOKED', 'integration-test'); await access.setAccess(f.org.id, 'APPROVED', 'integration-test');
    await expect(keys.authenticateApiKey(f.key.key)).rejects.toMatchObject({ code: 'API_KEY_REVOKED' });
  });

  it('operator-disabled projects cannot be restored by customer owners', async () => {
    const f = await fixture();
    await access.setProjectAccess(f.project.id, 'ARCHIVED', 'integration-test');
    await expect(keys.authenticateApiKey(f.key.key)).rejects.toMatchObject({ code: 'PROJECT_ARCHIVED' });
    await expect(keys.createApiKey(f.project.id, 'LIVE')).rejects.toMatchObject({ code: 'PROJECT_ARCHIVED' });
    const dashboard = await import('../src/services/dashboard.service.js');
    await expect(dashboard.updateProject(f.org.id, f.project.id, { status: 'ACTIVE' }, randomUUID())).rejects.toMatchObject({ code: 'PROJECT_DISABLED' });
    await access.setProjectAccess(f.project.id, 'ACTIVE', 'integration-test');
    await expect(keys.authenticateApiKey(f.key.key)).resolves.toMatchObject({ projectId: f.project.id });
  });

  it('HTTP errors/retrieval/replays do not consume quota; metrics exclude dashboard and health', async () => {
    const f = await fixture(1); const post = () => request(app).post('/v1/prices/quote').set('Authorization', `Bearer ${f.key.key}`);
    expect((await post().send({ ...input, amount: -1 })).status).toBe(400);
    const created = await post().set('Idempotency-Key', 'http').send(input); expect(created.status).toBe(201);
    expect((await post().set('Idempotency-Key', 'http').send(input)).status).toBe(201);
    expect((await request(app).get(`/v1/prices/quotes/${created.body.data.quoteId}`).set('Authorization', `Bearer ${f.key.key}`)).status).toBe(200);
    expect((await post().send(input)).body.error.code).toBe('QUOTA_EXCEEDED');
    await metrics.flushRequestMetrics(); const before = await db.requestMetricDaily.aggregate({ _sum: { count: true } });
    await request(app).get('/health'); await request(app).get('/v1/dashboard/organizations'); await metrics.flushRequestMetrics();
    expect((await db.requestMetricDaily.aggregate({ _sum: { count: true } }))._sum.count).toBe(before._sum.count);
    expect((await quota.getQuota(f.org.id)).organization.used).toBe(1);
  });

  it('analytics failure after commit cannot fail the response or lose the success ledger', async () => {
    const f = await fixture(); const spy = vi.spyOn(db.requestMetricDaily, 'upsert').mockRejectedValueOnce(new Error('metrics down'));
    const response = await request(app).post('/v1/prices/quote').set('Authorization', `Bearer ${f.key.key}`).send(input);
    expect(response.status).toBe(201); await metrics.flushRequestMetrics(); spy.mockRestore();
    expect(await db.businessOperation.count({ where: { projectId: f.project.id } })).toBe(1);
  });

  it('failure of transactional success recording rolls back quote, quota and identity together', async () => {
    const f = await fixture();
    // A database CHECK failure occurs after quote creation, inside the same transaction.
    await db.$executeRawUnsafe(`ALTER TABLE "${schema}"."BusinessOperation" ADD CONSTRAINT "injected_failure" CHECK ("projectId" <> '${f.project.id}'::uuid)`);
    try { await expect(f.ops.create(input, f.auth, 'rollback')).rejects.toBeDefined(); }
    finally { await db.$executeRawUnsafe(`ALTER TABLE "${schema}"."BusinessOperation" DROP CONSTRAINT "injected_failure"`); }
    expect(await db.quote.count({ where: { projectId: f.project.id } })).toBe(0);
    expect((await quota.getQuota(f.org.id)).organization.used).toBe(0);
    expect((await f.ops.create(input, f.auth, 'rollback')).replayed).toBe(false);
  });

  it('feedback ownership and analytics are scoped; billing webhook is inactive', async () => {
    const f = await fixture(); const q = await f.ops.create(input, f.auth); await f.ops.verify(q.quote.quoteId, f.auth);
    const a = await (await import('../src/services/analytics.service.js')).getAnalytics(f.org.id);
    expect(a.creations).toBe(1); expect(a.verifications).toBe(1); expect(a.quoteBehavior.verificationRate).toBe(100);
    expect(a.currencies.USD).toBe(2); expect(a.pricingModes.LOCALIZED).toBe(2);
    const feedback = await import('../src/services/feedback.service.js');
    await expect(feedback.submitFeedback(randomUUID(), randomUUID(), { rating: 'USEFUL', quoteId: q.quote.quoteId })).rejects.toMatchObject({ code: 'RESOURCE_NOT_FOUND' });
    expect((await request(app).post('/v1/billing/webhook').send({})).status).toBe(404);
  });
});
