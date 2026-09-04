import { prisma } from '../lib/prisma.js';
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

export const listPlatformOrganizations = async (status?: 'PENDING' | 'APPROVED' | 'DISABLED' | 'REVOKED') => {
  const organizations = await prisma.organization.findMany({
    where: status ? { accessStatus: status } : undefined,
    orderBy: [{ accessStatus: 'asc' }, { createdAt: 'desc' }], take: 200,
    select: {
      id: true, name: true, accessStatus: true, monthlyRequestLimit: true, createdAt: true,
      memberships: { select: { role: true, user: { select: { name: true, email: true } } } },
      _count: { select: { projects: true } },
    },
  });
  const priority = { PENDING: 0, APPROVED: 1, DISABLED: 2, REVOKED: 3 } as const;
  const results = organizations.map(({ _count, ...organization }) => ({
    ...organization,
    projectCount: _count.projects,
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
        id: true, name: true, status: true, disabledByAdmin: true, monthlyRequestLimit: true, createdAt: true,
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
