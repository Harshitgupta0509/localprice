import { prisma } from '../lib/prisma.js';
import { AppError } from '../utils/app-error.js';
import { revokeApiKey } from './api-key.service.js';
import { setAccess, setProjectAccess, setQuota } from './access-admin.service.js';
import { getAdminAnalytics } from './analytics.service.js';
import { getQuota } from './early-access.service.js';

export const getPlatformOverview = async () => {
  const [analytics, pendingOrganizations, restrictedOrganizations] = await Promise.all([
    getAdminAnalytics(),
    prisma.organization.count({ where: { accessStatus: 'PENDING' } }),
    prisma.organization.count({ where: { accessStatus: { in: ['DISABLED', 'REVOKED'] } } }),
  ]);
  return { ...analytics, access: { pendingOrganizations, restrictedOrganizations } };
};

export const listPlatformOrganizations = async (status?: 'PENDING' | 'APPROVED' | 'DISABLED' | 'REVOKED') => {
  const organizations = await prisma.organization.findMany({
    where: status ? { accessStatus: status } : undefined,
    orderBy: [{ accessStatus: 'asc' }, { createdAt: 'desc' }], take: 200,
    select: {
      id: true, name: true, accessStatus: true, monthlyRequestLimit: true, createdAt: true,
      memberships: { select: { role: true, user: { select: { name: true, email: true } } } },
      projects: { select: { id: true, name: true, status: true, disabledByAdmin: true, monthlyRequestLimit: true, createdAt: true,
        apiKeys: { select: { id: true, keyPrefix: true, mode: true, status: true, lastUsedAt: true, createdAt: true } },
      } },
    },
  });
  return Promise.all(organizations.map(async (organization) => ({ ...organization, quota: await getQuota(organization.id) })));
};

export const changeOrganizationAccess = (organizationId: string, status: 'APPROVED' | 'DISABLED' | 'REVOKED', operator: string) => setAccess(organizationId, status, operator);
export const changeOrganizationQuota = (organizationId: string, limit: number, operator: string) => setQuota(organizationId, limit, operator);
export const changeProjectQuota = (organizationId: string, projectId: string, limit: number, operator: string) => setQuota(organizationId, limit, operator, projectId);
export const changeProjectAccess = (projectId: string, status: 'ACTIVE' | 'ARCHIVED', operator: string) => setProjectAccess(projectId, status, operator);

export const revokePlatformApiKey = async (organizationId: string, projectId: string, apiKeyId: string, operator: string) => {
  const key = await prisma.apiKey.findFirst({ where: { id: apiKeyId, projectId, project: { organizationId } } });
  if (!key) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'API key not found');
  const revoked = await revokeApiKey(apiKeyId);
  await prisma.accessAudit.create({ data: { organizationId, action: 'API_KEY_REVOKED', operator, metadata: { projectId, apiKeyId } } });
  return revoked;
};
