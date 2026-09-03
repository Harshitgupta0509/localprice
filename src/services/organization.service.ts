import { prisma } from '../lib/prisma.js';
import { AppError } from '../utils/app-error.js';
import { defaultQuota } from './early-access.service.js';

export const createOrganization = async (name: string) => prisma.organization.create({
  data: { name, accessStatus: 'PENDING', monthlyRequestLimit: defaultQuota() },
});

export const createProject = async (organizationId: string, name: string) => {
  const organization = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: { id: true },
  });
  if (!organization) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Organization not found');
  return prisma.project.create({ data: { organizationId, name, monthlyRequestLimit: defaultQuota() } });
};
