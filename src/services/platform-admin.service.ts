import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { sqlTable } from '../lib/sql-table.js';
import { AppError } from '../utils/app-error.js';
import { createApiKey, revokeApiKey } from './api-key.service.js';
import { setAccess, setProjectAccess, setQuota } from './access-admin.service.js';
import { calendarMonthPeriod } from './early-access.service.js';

export const getPlatformOverview = async () => {
  // The operator console needs a small, dependable operational summary. Keep it
  // independent from optional analytics aggregation so an analytics query can
  // never prevent an administrator from approving or disabling access.
  const [organizations, pendingOrganizations, approvedOrganizations, restrictedOrganizations, activeProjects, activeKeys] = await Promise.all([
    prisma.organization.count(),
    prisma.organization.count({ where: { accessStatus: 'PENDING' } }),
    prisma.organization.count({ where: { accessStatus: 'APPROVED' } }),
    prisma.organization.count({ where: { accessStatus: { in: ['DISABLED', 'REVOKED'] } } }),
    prisma.project.count({ where: { status: 'ACTIVE', disabledByAdmin: false } }),
    prisma.apiKey.count({ where: { status: 'ACTIVE' } }),
  ]);
  return {
    adoption: { organizations, approvedOrganizations, activeProjects, activeKeys },
    access: { pendingOrganizations, restrictedOrganizations },
  };
};

export type OrganizationActivity = {
  usedThisMonth: number; activeKeys: number; quotes: number; verifiedQuotes: number; liveQuotes: number;
  lastQuoteAt: Date | null; feedbackCount: number;
};

// Activation and usage signals for customer validation. Best effort: a failure
// returns no activity rather than hiding the access controls that sit beside it.
const getOrganizationActivity = async (organizationIds: string[]) => {
  const activity = new Map<string, OrganizationActivity>();
  if (!organizationIds.length) return activity;
  const { periodStart } = calendarMonthPeriod();
  try {
    const rows = await prisma.$queryRaw<(OrganizationActivity & { organizationId: string })[]>(Prisma.sql`
      SELECT
        o."id"::text AS "organizationId",
        COALESCE((SELECT qp."used" FROM ${sqlTable('QuotaPeriod')} qp
          WHERE qp."organizationId" = o."id" AND qp."scopeKey" = 'organization' AND qp."periodStart" = ${periodStart}), 0)::int AS "usedThisMonth",
        (SELECT COUNT(*)::int FROM ${sqlTable('ApiKey')} k INNER JOIN ${sqlTable('Project')} p ON p."id" = k."projectId"
          WHERE p."organizationId" = o."id" AND k."status"::text = 'ACTIVE') AS "activeKeys",
        (SELECT COUNT(*)::int FROM ${sqlTable('Quote')} q INNER JOIN ${sqlTable('Project')} p ON p."id" = q."projectId"
          WHERE p."organizationId" = o."id") AS "quotes",
        (SELECT COUNT(*)::int FROM ${sqlTable('Quote')} q INNER JOIN ${sqlTable('Project')} p ON p."id" = q."projectId"
          WHERE p."organizationId" = o."id" AND q."firstVerifiedAt" IS NOT NULL) AS "verifiedQuotes",
        (SELECT COUNT(*)::int FROM ${sqlTable('Quote')} q INNER JOIN ${sqlTable('Project')} p ON p."id" = q."projectId"
          WHERE p."organizationId" = o."id" AND q."apiMode"::text = 'LIVE') AS "liveQuotes",
        (SELECT MAX(q."createdAt") FROM ${sqlTable('Quote')} q INNER JOIN ${sqlTable('Project')} p ON p."id" = q."projectId"
          WHERE p."organizationId" = o."id") AS "lastQuoteAt",
        (SELECT COUNT(*)::int FROM ${sqlTable('Feedback')} f WHERE f."organizationId" = o."id") AS "feedbackCount"
      FROM ${sqlTable('Organization')} o
      WHERE o."id"::text IN (${Prisma.join(organizationIds)})
    `);
    for (const { organizationId, ...row } of rows) activity.set(organizationId, row);
  } catch {
    // Signals are optional context for the owner; access decisions never wait on them.
  }
  return activity;
};

export const listPlatformFeedback = async () => {
  const feedback = await prisma.feedback.findMany({
    orderBy: { createdAt: 'desc' }, take: 200,
    select: { id: true, organizationId: true, userId: true, rating: true, comment: true, projectId: true, quoteId: true, createdAt: true,
      organization: { select: { name: true } } },
  });
  const [users, projects] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: [...new Set(feedback.map((entry) => entry.userId))] } }, select: { id: true, name: true, email: true } }),
    prisma.project.findMany({ where: { id: { in: [...new Set(feedback.flatMap((entry) => entry.projectId ? [entry.projectId] : []))] } }, select: { id: true, name: true } }),
  ]);
  return feedback.map(({ organization, userId, projectId, ...entry }) => ({
    ...entry,
    organizationName: organization.name,
    author: users.find((user) => user.id === userId) ?? null,
    project: projects.find((project) => project.id === projectId) ?? null,
  }));
};

export const listPlatformOrganizations = async (status?: 'PENDING' | 'APPROVED' | 'DISABLED' | 'REVOKED') => {
  type QueueRow = { id: string; name: string; accessStatus: 'PENDING' | 'APPROVED' | 'DISABLED' | 'REVOKED'; monthlyRequestLimit: number; createdAt: Date; projectCount: number };
  const where = status ? Prisma.sql`WHERE o."accessStatus"::text = ${status}` : Prisma.empty;
  // This queue is the owner's emergency control surface. Keep it independent
  // from Prisma relation expansion and all optional analytics tables so an
  // auxiliary failure can never hide the Approve/Disable/Revoke controls.
  const organizations = await prisma.$queryRaw<QueueRow[]>(Prisma.sql`
    SELECT
      o."id"::text AS "id",
      o."name",
      o."accessStatus"::text AS "accessStatus",
      o."monthlyRequestLimit",
      o."createdAt",
      (SELECT COUNT(*)::int FROM ${sqlTable('Project')} p WHERE p."organizationId" = o."id") AS "projectCount"
    FROM ${sqlTable('Organization')} o
    ${where}
    ORDER BY
      CASE o."accessStatus"::text WHEN 'PENDING' THEN 0 WHEN 'APPROVED' THEN 1 WHEN 'DISABLED' THEN 2 ELSE 3 END,
      o."createdAt" DESC
    LIMIT 200
  `);
  let membershipRows: { organizationId: string; role: string; name: string; email: string }[] = [];
  try {
    if (organizations.length === 0) return [];
    membershipRows = await prisma.$queryRaw(Prisma.sql`
      SELECT m."organizationId"::text AS "organizationId", m."role"::text AS "role", u."name", u."email"
      FROM ${sqlTable('OrganizationMembership')} m
      INNER JOIN ${sqlTable('User')} u ON u."id" = m."userId"
      WHERE m."organizationId"::text IN (${Prisma.join(organizations.map((organization) => organization.id))})
    `);
  } catch {
    // Owner identity is helpful context, never a dependency for access control.
  }
  const activity = await getOrganizationActivity(organizations.map((organization) => organization.id));
  const priority = { PENDING: 0, APPROVED: 1, DISABLED: 2, REVOKED: 3 } as const;
  const results = organizations.map((organization) => ({
    ...organization,
    activity: activity.get(organization.id) ?? null,
    memberships: membershipRows.filter((membership) => membership.organizationId === organization.id).map((membership) => ({
      role: membership.role,
      user: { name: membership.name, email: membership.email },
    })),
  }));
  return results.sort((left, right) => priority[left.accessStatus] - priority[right.accessStatus]);
};

export const getPlatformOrganization = async (organizationId: string) => {
  const period = calendarMonthPeriod();
  const organization = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: {
      id: true, name: true, accessStatus: true, monthlyRequestLimit: true, createdAt: true,
      memberships: { select: { role: true, user: { select: { name: true, email: true } } } },
      projects: { orderBy: { createdAt: 'desc' }, select: {
        id: true, name: true, status: true, disabledByAdmin: true, monthlyRequestLimit: true, createdAt: true, liveStatus: true, liveDecisionNote: true,
        apiKeys: { orderBy: { createdAt: 'desc' }, select: { id: true, keyPrefix: true, mode: true, status: true, lastUsedAt: true, createdAt: true } },
      } },
      quotaPeriods: { where: { periodStart: period.periodStart }, select: { scopeKey: true, used: true } },
      auditEvents: { where: { action: 'EARLY_ACCESS_REQUESTED' }, orderBy: { createdAt: 'desc' }, take: 1, select: { createdAt: true } },
    },
  });
  if (!organization) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Organization not found');
  const { quotaPeriods, auditEvents, ...details } = organization;
  const usage = (scopeKey: string, limit: number) => {
    const used = quotaPeriods.find((row) => row.scopeKey === scopeKey)?.used ?? 0;
    return { limit, used, remaining: Math.max(0, limit - used) };
  };
  return {
    ...details,
    accessRequestedAt: auditEvents[0]?.createdAt.toISOString() ?? null,
    quota: {
      ...period,
      organization: usage('organization', details.monthlyRequestLimit),
      projects: details.projects.map((project) => ({ id: project.id, name: project.name, ...usage(project.id, project.monthlyRequestLimit) })),
    },
  };
};

export const changeOrganizationAccess = (organizationId: string, status: 'APPROVED' | 'DISABLED' | 'REVOKED', operator: string) => setAccess(organizationId, status, operator);
export const changeOrganizationQuota = (organizationId: string, limit: number, operator: string) => setQuota(organizationId, limit, operator);
export const changeProjectQuota = (organizationId: string, projectId: string, limit: number, operator: string) => setQuota(organizationId, limit, operator, projectId);
export const changeProjectAccess = (projectId: string, status: 'ACTIVE' | 'ARCHIVED', operator: string) => setProjectAccess(projectId, status, operator);

export const createPlatformApiKey = async (organizationId: string, projectId: string, mode: 'TEST' | 'LIVE', operator: string) => {
  const project = await prisma.project.findFirst({ where: { id: projectId, organizationId }, select: { id: true } });
  if (!project) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Project not found');
  const created = await createApiKey(projectId, mode);
  await prisma.accessAudit.create({ data: { organizationId, action: 'API_KEY_CREATED', operator, metadata: { projectId, apiKeyId: created.id, mode } } });
  return created;
};

export const revokePlatformApiKey = async (organizationId: string, projectId: string, apiKeyId: string, operator: string) => {
  const key = await prisma.apiKey.findFirst({ where: { id: apiKeyId, projectId, project: { organizationId } } });
  if (!key) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'API key not found');
  const revoked = await revokeApiKey(apiKeyId);
  await prisma.accessAudit.create({ data: { organizationId, action: 'API_KEY_REVOKED', operator, metadata: { projectId, apiKeyId } } });
  return revoked;
};
