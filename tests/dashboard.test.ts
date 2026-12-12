import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  users: new Map<string, any>(),
  organizations: new Map<string, any>(),
  memberships: new Map<string, any>(),
  sessions: new Map<string, any>(),
  projects: new Map<string, any>(),
  apiKeys: new Map<string, any>(),
  auditEvents: [] as any[],
  usageCalls: [] as any[],
  subscriptions: new Map<string, any>(),
  sequence: 0,
}));

const nextId = () => `00000000-0000-4000-8000-${String(++state.sequence).padStart(12, '0')}`;

vi.mock('../src/lib/prisma.js', () => {
  const db: any = {
    $queryRaw: vi.fn(async (query) => {
      if (query.sql?.includes('AS "projectCount"')) return [...state.organizations.values()].map((org) => ({
        ...org, projectCount: [...state.projects.values()].filter((p) => p.organizationId === org.id).length,
      }));
      return [];
    }),
    user: {
      create: vi.fn(async ({ data }) => { const value = { ...data, id: nextId(), createdAt: new Date(), updatedAt: new Date() }; state.users.set(value.id, value); return value; }),
      findUnique: vi.fn(async ({ where }) => [...state.users.values()].find((user) => user.id === where.id || user.email === where.email) ?? null),
    },
    organization: {
      create: vi.fn(async ({ data }) => { const value = { ...data, id: nextId(), createdAt: new Date(), updatedAt: new Date() }; state.organizations.set(value.id, value); return value; }),
      findUnique: vi.fn(async ({ where }) => state.organizations.get(where.id) ?? null),
      update: vi.fn(async ({ where, data }) => { const value = { ...state.organizations.get(where.id), ...data }; state.organizations.set(where.id, value); return value; }),
    },
    organizationMembership: {
      create: vi.fn(async ({ data }) => { const value = { ...data, createdAt: new Date() }; state.memberships.set(`${data.userId}:${data.organizationId}`, value); return value; }),
      findUnique: vi.fn(async ({ where }) => state.memberships.get(`${where.userId_organizationId.userId}:${where.userId_organizationId.organizationId}`) ?? null),
      findMany: vi.fn(async ({ where }) => [...state.memberships.values()].filter((item) => item.userId === where.userId).map((item) => ({ ...item, organization: { ...state.organizations.get(item.organizationId), _count: { projects: [...state.projects.values()].filter((project) => project.organizationId === item.organizationId).length } } }))),
    },
    subscription: {
      create: vi.fn(async ({ data }) => { const value = { ...data, id: nextId(), createdAt: new Date(), updatedAt: new Date() }; state.subscriptions.set(data.organizationId, value); return value; }),
      findUnique: vi.fn(async ({ where }) => state.subscriptions.get(where.organizationId) ?? null),
    },
    dashboardSession: {
      create: vi.fn(async ({ data }) => { const value = { ...data, id: nextId(), createdAt: new Date(), lastSeenAt: new Date() }; state.sessions.set(value.tokenHash, value); return value; }),
      findUnique: vi.fn(async ({ where }) => { const session = state.sessions.get(where.tokenHash); if (!session) return null; return { ...session, user: state.users.get(session.userId) }; }),
      update: vi.fn(async ({ where, data }) => { const session = [...state.sessions.values()].find((item) => item.id === where.id); if (session) Object.assign(session, data); return session; }),
      delete: vi.fn(async ({ where }) => { const entry = [...state.sessions.entries()].find(([, item]) => item.id === where.id); if (entry) state.sessions.delete(entry[0]); return entry?.[1]; }),
    },
    project: {
      findUniqueOrThrow: vi.fn(async ({ where }) => { const p = state.projects.get(where.id); return { ...p, organization: state.organizations.get(p.organizationId) }; }),
      create: vi.fn(async ({ data }) => { const value = { ...data, id: nextId(), status: 'ACTIVE', pricingConfig: null, archivedAt: null, createdAt: new Date(), updatedAt: new Date() }; state.projects.set(value.id, value); return value; }),
      findUnique: vi.fn(async ({ where }) => { const p = state.projects.get(where.id); return p ? { ...p, organization: state.organizations.get(p.organizationId) } : null; }),
      findFirst: vi.fn(async ({ where }) => { const project = state.projects.get(where.id); return project && (!where.organizationId || project.organizationId === where.organizationId) && (!where.status || project.status === where.status) ? project : null; }),
      findMany: vi.fn(async ({ where }) => [...state.projects.values()].filter((project) => project.organizationId === where.organizationId).map((project) => ({ ...project, _count: { apiKeys: [...state.apiKeys.values()].filter((key) => key.projectId === project.id).length, quotes: 0 } }))),
      update: vi.fn(async ({ where, data }) => { const project = { ...state.projects.get(where.id), ...data, updatedAt: new Date() }; state.projects.set(where.id, project); return project; }),
    },
    apiKey: {
      create: vi.fn(async ({ data }) => { const value = { ...data, id: nextId(), status: 'ACTIVE', createdAt: new Date(), lastUsedAt: null, revokedAt: null }; state.apiKeys.set(value.id, value); return value; }),
      findMany: vi.fn(async ({ where }) => [...state.apiKeys.values()].filter((key) => key.projectId === where.projectId)),
      findFirst: vi.fn(async ({ where }) => [...state.apiKeys.values()].find((key) => key.id === where.id && key.projectId === where.projectId) ?? null),
      findUnique: vi.fn(async ({ where, include }) => { const key = [...state.apiKeys.values()].find((item) => item.id === where.id || item.keyPrefix === where.keyPrefix); if (!key) return null; return include ? { ...key, project: state.projects.get(key.projectId) } : key; }),
      update: vi.fn(async ({ where, data }) => { const key = state.apiKeys.get(where.id); Object.assign(key, data); return key; }),
    },
    auditEvent: {
      create: vi.fn(async ({ data }) => { const value = { ...data, id: nextId(), createdAt: new Date() }; state.auditEvents.push(value); return value; }),
      findMany: vi.fn(async () => state.auditEvents),
      findFirst: vi.fn(async ({ where }) => [...state.auditEvents].reverse().find((event) =>
        (!where.actorUserId || event.actorUserId === where.actorUserId)
        && event.organizationId === where.organizationId
        && event.action === where.action) ?? null),
    },
    accessAudit: {
      create: vi.fn(async ({ data }) => ({ ...data, id: nextId(), createdAt: new Date() })),
    },
    apiUsageDaily: { upsert: vi.fn(async (args) => { state.usageCalls.push(args); return args; }) },
    $transaction: vi.fn(async (value) => typeof value === 'function' ? value(db) : Promise.all(value)),
  };
  return { prisma: db };
});

vi.mock('../src/services/dashboard-auth-rate-limit.service.js', () => ({
  dashboardAuthRateLimiter: { consume: vi.fn(async () => ({ count: 1, ttl: 300 })) },
}));

const { createApp } = await import('../src/app.js');
const { authenticateApiKey } = await import('../src/services/api-key.service.js');
const { applyProjectPricingDefaults } = await import('../src/services/project-pricing.service.js');
const app = createApp();

const signupBody = { name: 'Harsh Owner', email: 'owner@example.com', password: 'correct horse battery staple', organizationName: 'Acme Tools' };

beforeEach(() => {
  state.users.clear(); state.organizations.clear(); state.memberships.clear(); state.sessions.clear();
  state.projects.clear(); state.apiKeys.clear(); state.subscriptions.clear(); state.auditEvents.length = 0; state.usageCalls.length = 0; state.sequence = 0;
});

describe('Phase 6 dashboard', () => {
  it('loads the owner approval queue through query validation', async () => {
    const agent = request.agent(app);
    await agent.post('/v1/dashboard/auth/signup').send(signupBody);
    const response = await agent.get('/v1/dashboard/admin/organizations');
    expect(response.status).toBe(200);
    expect(response.body.data).toEqual([expect.objectContaining({ name: 'Acme Tools', accessStatus: 'PENDING' })]);
    expect((await agent.get('/v1/dashboard/admin/organizations?status=PENDING')).status).toBe(200);
    expect((await agent.get('/v1/dashboard/admin/organizations?status=INVALID')).status).toBe(400);
  });
  it('connects client request, owner approval, client key creation and owner revocation', async () => {
    const owner = request.agent(app);
    const ownerSignup = await owner.post('/v1/dashboard/auth/signup').send(signupBody);
    const ownerCsrf = ownerSignup.body.data.csrfToken;
    const client = request.agent(app);
    const signup = await client.post('/v1/dashboard/auth/signup').send({ ...signupBody, email: 'client@example.com', organizationName: 'Client integration' });
    const orgId = signup.body.data.memberships[0].organization.id;
    const csrf = signup.body.data.csrfToken;
    const project = await client.post(`/v1/dashboard/organizations/${orgId}/projects`).set('X-CSRF-Token', csrf).send({ name: 'Client API' });
    const projectId = project.body.data.id;
    const keysPath = `/v1/dashboard/organizations/${orgId}/projects/${projectId}/api-keys`;
    expect((await client.post(keysPath).set('X-CSRF-Token', csrf).send({ mode: 'TEST' })).status).toBe(403);
    expect((await client.post(`/v1/dashboard/organizations/${orgId}/access-request`).set('X-CSRF-Token', csrf)).status).toBe(200);
    expect((await client.get('/v1/dashboard/admin/organizations')).status).toBe(403);
    const queue = await owner.get('/v1/dashboard/admin/organizations');
    expect(queue.status).toBe(200);
    expect(queue.body.data).toContainEqual(expect.objectContaining({ id: orgId, accessStatus: 'PENDING' }));
    const accessPath = `/v1/dashboard/admin/organizations/${orgId}/access`;
    expect((await owner.post(accessPath).set('X-CSRF-Token', ownerCsrf).send({ status: 'APPROVED' })).status).toBe(200);
    const clientStatus = await client.get('/v1/dashboard/organizations');
    expect(clientStatus.body.data[0].accessStatus).toBe('APPROVED');
    const key = await client.post(keysPath).set('X-CSRF-Token', csrf).send({ mode: 'TEST' });
    expect(key.status).toBe(201);
    expect(key.body.data.key).toMatch(/^lp_test_/);
    expect((await owner.patch(`/v1/dashboard/admin/organizations/${orgId}/quota`).set('X-CSRF-Token', ownerCsrf).send({ monthlyRequestLimit: 500 })).status).toBe(200);
    expect(state.organizations.get(orgId).monthlyRequestLimit).toBe(500);
    expect((await owner.post(accessPath).set('X-CSRF-Token', ownerCsrf).send({ status: 'DISABLED' })).status).toBe(200);
    expect((await client.post(keysPath).set('X-CSRF-Token', csrf).send({ mode: 'LIVE' })).status).toBe(403);
    const revoked = await owner.post(`/v1/dashboard/admin/organizations/${orgId}/projects/${projectId}/api-keys/${key.body.data.id}/revoke`).set('X-CSRF-Token', ownerCsrf);
    expect(revoked.status).toBe(200);
    await expect(authenticateApiKey(key.body.data.key)).rejects.toMatchObject({ code: 'API_KEY_REVOKED' });
  });
  it('signs up a user, creates an OWNER membership, and stores a password hash', async () => {
    const response = await request(app).post('/v1/dashboard/auth/signup').send(signupBody);
    expect(response.status).toBe(201);
    expect(response.body.data.memberships[0].role).toBe('OWNER');
    expect(response.body.data.memberships[0].organization.accessStatus).toBe('PENDING');
    expect(state.subscriptions.size).toBe(0);
    const stored = [...state.users.values()][0];
    expect(stored.passwordHash).not.toContain(signupBody.password);
    expect(stored).not.toHaveProperty('password');
    expect(response.headers['set-cookie']![0]).toContain('HttpOnly');
  });

  it('logs in with valid credentials and rejects an invalid password', async () => {
    await request(app).post('/v1/dashboard/auth/signup').send(signupBody);
    expect((await request(app).post('/v1/dashboard/auth/login').send({ email: signupBody.email, password: signupBody.password })).status).toBe(200);
    const invalid = await request(app).post('/v1/dashboard/auth/login').send({ email: signupBody.email, password: 'incorrect password value' });
    expect(invalid.status).toBe(401);
    expect(invalid.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('allows only the configured platform owner through the owner login endpoint', async () => {
    await request(app).post('/v1/dashboard/auth/signup').send(signupBody);
    const owner = await request(app).post('/v1/dashboard/auth/owner-login').send({ email: signupBody.email, password: signupBody.password });
    expect(owner.status).toBe(200);
    expect(owner.body.data.isPlatformAdmin).toBe(true);

    const clientBody = { ...signupBody, email: 'client@example.com', organizationName: 'Client Company' };
    await request(app).post('/v1/dashboard/auth/signup').send(clientBody);
    const client = await request(app).post('/v1/dashboard/auth/owner-login').send({ email: clientBody.email, password: clientBody.password });
    expect(client.status).toBe(403);
    expect(client.body.error.code).toBe('PLATFORM_ADMIN_REQUIRED');
    expect(client.headers['set-cookie']).toBeUndefined();
  });

  it('protects dashboard routes and handles expired sessions', async () => {
    expect((await request(app).get('/v1/dashboard/organizations')).status).toBe(401);
    const agent = request.agent(app);
    await agent.post('/v1/dashboard/auth/signup').send(signupBody);
    expect((await agent.get('/v1/dashboard/organizations')).status).toBe(200);
    for (const session of state.sessions.values()) session.expiresAt = new Date(Date.now() - 1);
    const expired = await agent.get('/v1/dashboard/organizations');
    expect(expired.status).toBe(401);
    expect(expired.body.error.code).toBe('SESSION_EXPIRED');
  });

  it('enforces CSRF protection for dashboard mutations', async () => {
    const agent = request.agent(app);
    const signup = await agent.post('/v1/dashboard/auth/signup').send(signupBody);
    expect((await agent.post('/v1/dashboard/auth/logout')).status).toBe(403);
    expect((await agent.post('/v1/dashboard/auth/logout').set('X-CSRF-Token', signup.body.data.csrfToken)).status).toBe(204);
    expect((await agent.get('/v1/dashboard/auth/session')).status).toBe(401);
    expect(state.sessions.size).toBe(0);
    await request(app).post('/v1/dashboard/auth/signup').send({ ...signupBody, email: 'another@example.com' });
    const login = await agent.post('/v1/dashboard/auth/login').send({ email: 'another@example.com', password: signupBody.password });
    expect(login.status).toBe(200);
    expect((await agent.get('/v1/dashboard/auth/session')).body.data.user.email).toBe('another@example.com');
  });

  it('allows an owner to create a project but hides another organization', async () => {
    const agent = request.agent(app);
    const signup = await agent.post('/v1/dashboard/auth/signup').send(signupBody);
    const organizationId = signup.body.data.memberships[0].organization.id;
    const created = await agent.post(`/v1/dashboard/organizations/${organizationId}/projects`).set('X-CSRF-Token', signup.body.data.csrfToken).send({ name: 'SaaS App' });
    expect(created.status).toBe(201);
    expect(state.auditEvents[0].action).toBe('PROJECT_CREATED');
    const denied = await agent.get('/v1/dashboard/organizations/99999999-0000-4000-8000-000000000999/projects');
    expect(denied.status).toBe(404);
  });

  it('lets a pending organization explicitly send an approval request', async () => {
    const agent = request.agent(app);
    const signup = await agent.post('/v1/dashboard/auth/signup').send(signupBody);
    const organizationId = signup.body.data.memberships[0].organization.id;
    const response = await agent.post(`/v1/dashboard/organizations/${organizationId}/access-request`)
      .set('X-CSRF-Token', signup.body.data.csrfToken);
    expect(response.status).toBe(200);
    expect(response.body.data).toEqual({ accessStatus: 'PENDING', requestReceived: true });
    expect(state.auditEvents.at(-1)?.action).toBe('EARLY_ACCESS_REQUESTED');
    const repeated = await agent.post(`/v1/dashboard/organizations/${organizationId}/access-request`)
      .set('X-CSRF-Token', signup.body.data.csrfToken);
    expect(repeated.status).toBe(200);
    expect(state.auditEvents.filter((event) => event.action === 'EARLY_ACCESS_REQUESTED')).toHaveLength(1);
    const organizations = await agent.get('/v1/dashboard/organizations');
    expect(organizations.status).toBe(200);
    expect(organizations.body.data[0].accessRequestedAt).toBeTruthy();
  });

  it('keeps MEMBER access read-only and blocks API-key access to another project', async () => {
    const agent = request.agent(app);
    const signup = await agent.post('/v1/dashboard/auth/signup').send(signupBody);
    const organizationId = signup.body.data.memberships[0].organization.id;
    const membership = [...state.memberships.values()][0];
    membership.role = 'MEMBER';
    const forbidden = await agent.post(`/v1/dashboard/organizations/${organizationId}/projects`)
      .set('X-CSRF-Token', signup.body.data.csrfToken).send({ name: 'Forbidden project' });
    expect(forbidden.status).toBe(403);

    membership.role = 'OWNER';
    const foreignProjectId = nextId();
    state.projects.set(foreignProjectId, { id: foreignProjectId, organizationId: nextId(), status: 'ACTIVE' });
    const deniedKey = await agent.get(`/v1/dashboard/organizations/${organizationId}/projects/${foreignProjectId}/api-keys`);
    expect(deniedKey.status).toBe(404);
  });

  it('creates a key once, stores only its hash, masks listings, and revokes it', async () => {
    const agent = request.agent(app);
    const signup = await agent.post('/v1/dashboard/auth/signup').send(signupBody);
    const organizationId = signup.body.data.memberships[0].organization.id;
    const csrf = signup.body.data.csrfToken;
    state.organizations.get(organizationId).accessStatus = 'APPROVED';
    const project = await agent.post(`/v1/dashboard/organizations/${organizationId}/projects`).set('X-CSRF-Token', csrf).send({ name: 'API Project' });
    const created = await agent.post(`/v1/dashboard/organizations/${organizationId}/projects/${project.body.data.id}/api-keys`).set('X-CSRF-Token', csrf).send({ mode: 'TEST' });
    expect(created.status).toBe(201);
    expect(created.body.data.key).toMatch(/^lp_test_/);
    const stored = [...state.apiKeys.values()][0];
    expect(stored.secretHash).not.toContain(created.body.data.key);
    const list = await agent.get(`/v1/dashboard/organizations/${organizationId}/projects/${project.body.data.id}/api-keys`);
    expect(list.body.data[0]).not.toHaveProperty('key');
    expect(list.body.data[0].maskedKey).toContain('••••');
    await agent.post(`/v1/dashboard/organizations/${organizationId}/projects/${project.body.data.id}/api-keys/${created.body.data.id}/revoke`).set('X-CSRF-Token', csrf);
    await expect(authenticateApiKey(created.body.data.key)).rejects.toMatchObject({ code: 'API_KEY_REVOKED' });
  });

  it('lets the platform owner create a one-time client API key after approval', async () => {
    const agent = request.agent(app);
    const signup = await agent.post('/v1/dashboard/auth/signup').send(signupBody);
    const organizationId = signup.body.data.memberships[0].organization.id;
    const csrf = signup.body.data.csrfToken;
    state.organizations.get(organizationId).accessStatus = 'APPROVED';
    const project = await agent.post(`/v1/dashboard/organizations/${organizationId}/projects`)
      .set('X-CSRF-Token', csrf).send({ name: 'Owner-managed API' });
    const created = await agent.post(`/v1/dashboard/admin/organizations/${organizationId}/projects/${project.body.data.id}/api-keys`)
      .set('X-CSRF-Token', csrf).send({ mode: 'TEST' });
    expect(created.status).toBe(201);
    expect(created.body.data.key).toMatch(/^lp_test_/);
    expect(created.body.data.mode).toBe('TEST');
    expect([...state.apiKeys.values()]).toHaveLength(1);
  });

  it('applies project defaults, and dashboard rules cannot be overridden by a request', async () => {
    const organizationId = nextId(); const projectId = nextId();
    state.projects.set(projectId, { id: projectId, organizationId, status: 'ACTIVE', pricingConfig: { defaultProductType: 'saas', sellerConstraints: { minimumLocalizedPriceINR: 999, maximumLocalizedPriceINR: 2500 } } });
    const auth = { user: '', organizationId, projectId, apiKeyId: nextId(), apiMode: 'TEST' as const };
    const defaults = await applyProjectPricingDefaults({ amount: 49, currency: 'USD', targetMarket: 'IN' }, auth);
    expect(defaults.productType).toBe('saas');
    expect(defaults.sellerConstraints?.minimumLocalizedPriceINR).toBe(999);
    const typed = await applyProjectPricingDefaults({ amount: 49, currency: 'USD', targetMarket: 'IN', productType: 'ai_tool' }, auth);
    expect(typed.productType).toBe('ai_tool');
    await expect(applyProjectPricingDefaults({ amount: 49, currency: 'USD', targetMarket: 'IN', sellerConstraints: { minimumLocalizedPriceINR: 1 } }, auth))
      .rejects.toMatchObject({ code: 'RULES_MANAGED_IN_DASHBOARD' });
  });


});
