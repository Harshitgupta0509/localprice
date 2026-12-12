import { assertApproved, defaultQuota } from './early-access.service.js';
import { Prisma, type Quote } from '@prisma/client';
import type { CreateQuoteInput } from '../schemas/quote.schema.js';
import { prepareQuote, toQuoteResponse } from './quote.service.js';
import { prisma } from '../lib/prisma.js';
import type { ApiKeyRestrictionsInput, PricingRulesInput } from '../schemas/dashboard.schema.js';
import { notifyManagers } from './notification.service.js';
import { AppError } from '../utils/app-error.js';
import { createApiKey, revokeApiKey } from './api-key.service.js';
import { recordAuditEvent } from './audit.service.js';
import { readPricingConfig, writePricingConfig } from './pricing-strategy.service.js';

const jsonValue = (value: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;

export const listOrganizations = async (userId: string) => {
  const memberships = await prisma.organizationMembership.findMany({
    where: { userId },
    include: {
      organization: {
        include: { _count: { select: { projects: true } } },
      },
    },
    orderBy: { createdAt: 'asc' },
  });
  const requests = memberships.length ? await prisma.auditEvent.findMany({
    where: {
      organizationId: { in: memberships.map(({ organizationId }) => organizationId) },
      action: 'EARLY_ACCESS_REQUESTED',
    },
    orderBy: { createdAt: 'desc' },
    select: { organizationId: true, createdAt: true },
  }) : [];
  const requestedAt = new Map<string, Date>();
  for (const request of requests) {
    if (!requestedAt.has(request.organizationId)) requestedAt.set(request.organizationId, request.createdAt);
  }
  return memberships.map(({ role, organization }) => ({
    id: organization.id,
    name: organization.name,
    accessStatus: organization.accessStatus,
    role,
    projectCount: organization._count.projects,
    accessRequestedAt: requestedAt.get(organization.id)?.toISOString() ?? null,
    createdAt: organization.createdAt.toISOString(),
  }));
};

export const requestEarlyAccess = async (organizationId: string, actorUserId: string) => {
  const organization = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: { id: true, accessStatus: true },
  });
  if (!organization) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Organization not found');
  if (organization.accessStatus === 'REVOKED') {
    throw new AppError(403, 'ACCESS_REVOKED', 'Revoked access cannot be requested again from the dashboard');
  }
  if (organization.accessStatus === 'DISABLED') {
    throw new AppError(403, 'ACCESS_DISABLED', 'Contact LocalPrice support about disabled access');
  }
  if (organization.accessStatus === 'PENDING') {
    const existing = await prisma.auditEvent.findFirst({
      where: { actorUserId, organizationId, action: 'EARLY_ACCESS_REQUESTED' },
      orderBy: { createdAt: 'desc' },
    });
    if (!existing) {
      await recordAuditEvent({
        actorUserId,
        organizationId,
        action: 'EARLY_ACCESS_REQUESTED',
        resourceType: 'ORGANIZATION',
        resourceId: organizationId,
      });
    }
  }
  return { accessStatus: organization.accessStatus, requestReceived: organization.accessStatus === 'PENDING' };
};

export const getOverview = async (organizationId: string) => {
  const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
  const [activeProjects, quotesCreated, http, operations, recentActivity] = await Promise.all([
    prisma.project.count({ where: { organizationId, status: 'ACTIVE' } }),
    prisma.quote.count({ where: { project: { organizationId } } }),
    prisma.requestMetricDaily.aggregate({ where: { organizationId, date: { gte: monthStart } }, _sum: { count: true } }),
    prisma.businessOperation.groupBy({ by: ['operation', 'apiMode'], where: { project: { organizationId }, createdAt: { gte: monthStart } }, _count: true }),
    prisma.auditEvent.findMany({ where: { organizationId }, orderBy: { createdAt: 'desc' }, take: 8, select: { id: true, action: true, resourceType: true, resourceId: true, createdAt: true } }),
  ]);
  const usageByMode: Record<string, number> = { TEST: 0, LIVE: 0 };
  for (const row of operations) usageByMode[row.apiMode] = (usageByMode[row.apiMode] ?? 0) + row._count;
  return { activeProjects, quotesCreated, requestsThisMonth: http._sum.count ?? 0,
    quoteRequestsThisMonth: operations.filter(row => row.operation === 'QUOTE_CREATE').reduce((n, row) => n + row._count, 0),
    verificationRequestsThisMonth: operations.filter(row => row.operation === 'QUOTE_VERIFY').reduce((n, row) => n + row._count, 0),
    usageByMode, recentActivity: recentActivity.map(event => ({ ...event, createdAt: event.createdAt.toISOString() })),
  };
};

export const listProjects = async (organizationId: string) => prisma.project.findMany({
  where: { organizationId },
  orderBy: { createdAt: 'desc' },
  select: {
    id: true, name: true, status: true, pricingConfig: true, createdAt: true, archivedAt: true,
    _count: { select: { apiKeys: true, quotes: true } },
  },
});

export const createProject = async (organizationId: string, name: string, actorUserId: string) => {
  const project = await prisma.project.create({ data: { organizationId, name, monthlyRequestLimit: defaultQuota() } });
  await recordAuditEvent({ actorUserId, organizationId, action: 'PROJECT_CREATED', resourceType: 'PROJECT', resourceId: project.id });
  return project;
};

export const updateProject = async (
  organizationId: string,
  projectId: string,
  input: { name?: string; status?: 'ACTIVE' | 'ARCHIVED' },
  actorUserId: string,
) => {
  const existing = await prisma.project.findFirst({ where: { id: projectId, organizationId } });
  if (existing?.disabledByAdmin && input.status === 'ACTIVE') throw new AppError(403, 'PROJECT_DISABLED', 'Only a LocalPrice operator can restore this project');
  const project = await prisma.project.update({
    where: { id: projectId },
    data: {
      name: input.name,
      status: input.status,
      ...(input.status === 'ARCHIVED' ? { archivedAt: new Date() } : input.status === 'ACTIVE' ? { archivedAt: null } : {}),
    },
  });
  await recordAuditEvent({
    actorUserId, organizationId,
    action: input.status ? 'PROJECT_STATUS_UPDATED' : 'PROJECT_RENAMED',
    resourceType: 'PROJECT', resourceId: projectId,
  });
  return project;
};

export const listApiKeys = async (projectId: string) => {
  const keys = await prisma.apiKey.findMany({ where: { projectId }, orderBy: { createdAt: 'desc' } });
  return keys.map((key) => ({
    id: key.id,
    prefix: key.keyPrefix,
    maskedKey: `${key.keyPrefix}_••••••••`,
    mode: key.mode,
    label: key.label,
    allowedIps: key.allowedIps,
    status: key.status,
    createdAt: key.createdAt.toISOString(),
    lastUsedAt: key.lastUsedAt?.toISOString() ?? null,
    revokedAt: key.revokedAt?.toISOString() ?? null,
  }));
};

export const createDashboardApiKey = async (
  organizationId: string,
  projectId: string,
  mode: 'TEST' | 'LIVE',
  actorUserId: string,
) => {
  const key = await createApiKey(projectId, mode);
  await recordAuditEvent({ actorUserId, organizationId, action: 'API_KEY_CREATED', resourceType: 'API_KEY', resourceId: key.id, metadata: { mode } });
  await announceKey(organizationId, projectId, actorUserId, key.prefix, mode, 'created');
  return key;
};

// A new key is a security event, so every owner and admin hears about it.
const announceKey = async (organizationId: string, projectId: string, actorUserId: string, prefix: string, mode: 'TEST' | 'LIVE', verb: 'created' | 'rotated') => {
  const [actor, project] = await Promise.all([
    prisma.user.findUnique({ where: { id: actorUserId }, select: { name: true, email: true } }),
    prisma.project.findUnique({ where: { id: projectId }, select: { name: true } }),
  ]);
  await notifyManagers(organizationId, {
    subject: `A ${mode} API key was ${verb} for ${project?.name ?? 'a project'}`,
    lines: [
      `${actor ? `${actor.name} (${actor.email})` : 'Someone in your workspace'} ${verb === 'created' ? 'created' : 'rotated'} the ${mode} key ${prefix}_… for ${project?.name ?? 'your project'}.`,
      '', 'If this was not expected, revoke the key on the API keys page now.',
    ],
    link: '/app/api-keys',
  });
};

export const updateApiKeyRestrictions = async (organizationId: string, projectId: string, apiKeyId: string, input: ApiKeyRestrictionsInput, actorUserId: string) => {
  const existing = await assertKeyProject(apiKeyId, projectId);
  if (existing.status !== 'ACTIVE') throw new AppError(409, 'API_KEY_REVOKED', 'Revoked keys cannot be changed');
  const allowedIps = input.allowedIps === undefined ? undefined : [...new Set(input.allowedIps)];
  const key = await prisma.apiKey.update({
    where: { id: apiKeyId },
    data: { ...(input.label !== undefined ? { label: input.label || null } : {}), ...(allowedIps ? { allowedIps } : {}) },
  });
  await recordAuditEvent({
    actorUserId, organizationId, action: 'API_KEY_RESTRICTIONS_UPDATED', resourceType: 'API_KEY', resourceId: apiKeyId,
    metadata: { label: key.label, allowedIps: key.allowedIps },
  });
  return { id: key.id, label: key.label, allowedIps: key.allowedIps };
};

export const updateProjectSecurity = async (organizationId: string, projectId: string, requireBuyerCountry: boolean, actorUserId: string) => {
  const project = await prisma.project.update({ where: { id: projectId }, data: { requireBuyerCountry }, select: { id: true, requireBuyerCountry: true } });
  await recordAuditEvent({ actorUserId, organizationId, action: 'PROJECT_SECURITY_UPDATED', resourceType: 'PROJECT', resourceId: projectId, metadata: { requireBuyerCountry } });
  return project;
};

const assertKeyProject = async (apiKeyId: string, projectId: string) => {
  const key = await prisma.apiKey.findFirst({ where: { id: apiKeyId, projectId } });
  if (!key) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'API key not found');
  return key;
};

export const revokeDashboardApiKey = async (organizationId: string, projectId: string, apiKeyId: string, actorUserId: string) => {
  await assertKeyProject(apiKeyId, projectId);
  const key = await revokeApiKey(apiKeyId);
  await recordAuditEvent({ actorUserId, organizationId, action: 'API_KEY_REVOKED', resourceType: 'API_KEY', resourceId: apiKeyId });
  return key;
};

export const rotateDashboardApiKey = async (organizationId: string, projectId: string, apiKeyId: string, actorUserId: string) => {
  const existing = await assertKeyProject(apiKeyId, projectId);
  const replacement = await createApiKey(projectId, existing.mode);
  await revokeApiKey(apiKeyId);
  await recordAuditEvent({
    actorUserId, organizationId, action: 'API_KEY_ROTATED', resourceType: 'API_KEY', resourceId: apiKeyId,
    metadata: { replacementApiKeyId: replacement.id, mode: replacement.mode },
  });
  if (existing.allowedIps.length || existing.label) {
    await prisma.apiKey.update({ where: { id: replacement.id }, data: { allowedIps: existing.allowedIps, label: existing.label } });
  }
  await announceKey(organizationId, projectId, actorUserId, replacement.prefix, replacement.mode, 'rotated');
  return replacement;
};

export const getPricingRules = async (projectId: string) => {
  const project = await prisma.project.findUnique({ where: { id: projectId }, select: { pricingConfig: true } });
  if (!project) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Project not found');
  return readPricingConfig(project.pricingConfig).legacy;
};

export const updatePricingRules = async (organizationId: string, projectId: string, rules: PricingRulesInput, actorUserId: string) => {
  // Replaces only the v1 rules; a saved v2 strategy, its history and published prices are kept.
  const current = await prisma.project.findUnique({ where: { id: projectId }, select: { pricingConfig: true } });
  if (!current) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Project not found');
  const document = { ...readPricingConfig(current.pricingConfig), legacy: jsonValue(rules) as Record<string, unknown> };
  await prisma.project.update({ where: { id: projectId }, data: { pricingConfig: writePricingConfig(document) } });
  await recordAuditEvent({ actorUserId, organizationId, action: 'PRICING_RULES_UPDATED', resourceType: 'PROJECT', resourceId: projectId });
  return document.legacy;
};

export const listQuotes = async (organizationId: string, query: {
  projectId?: string; mode?: 'TEST' | 'LIVE'; status?: 'ACTIVE' | 'EXPIRED' | 'INVALIDATED';
  from?: string; to?: string; page: number; pageSize: number;
}) => {
  const where: Prisma.QuoteWhereInput = {
    project: { organizationId },
    ...(query.projectId ? { projectId: query.projectId } : {}),
    ...(query.mode ? { apiMode: query.mode } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...((query.from || query.to) ? { createdAt: { gte: query.from ? new Date(query.from) : undefined, lte: query.to ? new Date(query.to) : undefined } } : {}),
  };
  const [total, items] = await prisma.$transaction([
    prisma.quote.count({ where }),
    prisma.quote.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
      select: {
        publicId: true, projectId: true, sourceAmount: true, sourceCurrency: true,
        localizedAmount: true, localizedCurrency: true, productType: true, pricingMode: true,
        pricingModelVersion: true, status: true, apiMode: true, createdAt: true, expiresAt: true,
      },
    }),
  ]);
  return {
    items: items.map((quote) => ({
      ...quote,
      quoteId: quote.publicId,
      publicId: undefined,
      sourceAmount: quote.sourceAmount.toFixed(4),
      localizedAmount: quote.localizedAmount.toFixed(2),
      createdAt: quote.createdAt.toISOString(),
      expiresAt: quote.expiresAt.toISOString(),
    })),
    pagination: { page: query.page, pageSize: query.pageSize, total, pages: Math.ceil(total / query.pageSize) },
  };
};

export const getQuoteDetail = async (organizationId: string, quoteId: string) => {
  const quote = await prisma.quote.findFirst({ where: { publicId: quoteId, project: { organizationId } } });
  if (!quote) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Quote not found');
  return {
    quoteId: quote.publicId,
    projectId: quote.projectId,
    mode: quote.apiMode,
    status: quote.status,
    pricingMode: quote.pricingMode === 'FX' ? 'fx' : 'localized',
    source: { amount: quote.sourceAmount.toFixed(4), currency: quote.sourceCurrency },
    recommendation: { amount: quote.localizedAmount.toFixed(2), currency: quote.localizedCurrency, range: { min: quote.rangeMin?.toFixed(2) ?? null, max: quote.rangeMax?.toFixed(2) ?? null } },
    fx: { rate: quote.fxRate?.toFixed(10) ?? null, equivalentAmount: quote.fxEquivalentAmount?.toFixed(2) ?? null, provider: quote.fxProvider },
    adjustments: { affordabilityFactor: quote.affordabilityFactor?.toFixed(6) ?? null, categoryFactor: quote.categoryFactor?.toFixed(6) ?? null },
    constraints: { effectiveFloor: quote.effectiveFloor?.toFixed(2) ?? null, effectiveCeiling: quote.effectiveCeiling?.toFixed(2) ?? null },
    productType: quote.productType,
    pricingModelVersion: quote.pricingModelVersion,
    createdAt: quote.createdAt.toISOString(),
    expiresAt: quote.expiresAt.toISOString(),
  };
};

export const updateOrganization = async (organizationId: string, name: string, actorUserId: string) => {
  const organization = await prisma.organization.update({ where: { id: organizationId }, data: { name } });
  await recordAuditEvent({ actorUserId, organizationId, action: 'ORGANIZATION_SETTINGS_UPDATED', resourceType: 'ORGANIZATION', resourceId: organizationId });
  return organization;
};

export const listAuditEvents = async (organizationId: string) => prisma.auditEvent.findMany({
  where: { organizationId },
  orderBy: { createdAt: 'desc' },
  take: 50,
  select: { id: true, action: true, resourceType: true, resourceId: true, createdAt: true },
});

export const listMembers = async (organizationId: string) => {
  const memberships = await prisma.organizationMembership.findMany({
    where: { organizationId },
    include: { user: { select: { id: true, name: true, email: true } } },
    orderBy: { createdAt: 'asc' },
  });
  return memberships.map(({ role, createdAt, user }) => ({ ...user, role, createdAt: createdAt.toISOString() }));
};

export const addMember = async (organizationId: string, email: string, role: 'ADMIN' | 'MEMBER', actorUserId: string) => {
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'No LocalPrice user exists with that email');
  try {
    const membership = await prisma.organizationMembership.create({ data: { organizationId, userId: user.id, role } });
    await recordAuditEvent({ actorUserId, organizationId, action: 'MEMBER_ADDED', resourceType: 'USER', resourceId: user.id, metadata: { role } });
    return { id: user.id, name: user.name, email: user.email, role: membership.role };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new AppError(409, 'MEMBERSHIP_EXISTS', 'User already belongs to this organization');
    }
    throw error;
  }
};

export const updateMemberRole = async (organizationId: string, userId: string, role: 'ADMIN' | 'MEMBER', actorUserId: string) => {
  const existing = await prisma.organizationMembership.findUnique({ where: { userId_organizationId: { userId, organizationId } } });
  if (!existing) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Organization member not found');
  if (existing.role === 'OWNER') throw new AppError(409, 'OWNER_ROLE_PROTECTED', 'The owner role cannot be changed here');
  const membership = await prisma.organizationMembership.update({
    where: { userId_organizationId: { userId, organizationId } }, data: { role },
  });
  await recordAuditEvent({ actorUserId, organizationId, action: 'MEMBER_ROLE_UPDATED', resourceType: 'USER', resourceId: userId, metadata: { role } });
  return membership;
};

const previewDecimalFields = ['sourceAmount', 'localizedAmount', 'fxRate', 'fxEquivalentAmount', 'affordabilityFactor', 'categoryFactor',
  'rawRecommendedAmount', 'effectiveFloor', 'effectiveCeiling', 'rangeMin', 'rangeMax'] as const;

// Dashboard playground: runs the real pricing engine with the project's rules
// as a TEST request, but persists nothing and consumes no quota.
export const previewQuote = async (organizationId: string, projectId: string, input: CreateQuoteInput, now = new Date()) => {
  const organization = await prisma.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { accessStatus: true } });
  assertApproved(organization.accessStatus);
  const prepared = await prepareQuote(input, { organizationId, projectId, apiKeyId: 'dashboard-preview', apiMode: 'TEST' }, now);
  const decimals = Object.fromEntries(previewDecimalFields.map((field) => {
    const value = prepared[field];
    return [field, value === null || value === undefined ? null : new Prisma.Decimal(value.toString())];
  }));
  const { quoteId: _unsaved, ...preview } = toQuoteResponse({ ...prepared, ...decimals, id: 'preview', publicId: 'preview' } as unknown as Quote, now);
  return { ...preview, preview: true as const };
};
