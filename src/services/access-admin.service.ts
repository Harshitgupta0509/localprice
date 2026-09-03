// Operator-only service: called by the server-side CLI, never dashboard routes.
import { z } from 'zod';
import { sqlTable } from '../lib/sql-table.js';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../utils/app-error.js';

const quota = z.number().int().min(0).max(10_000_000);
const operatorSchema = z.string().trim().min(1).max(120);
export const setAccess = async (organizationId: string, status: 'APPROVED' | 'DISABLED' | 'REVOKED', operator: string) => {
  operatorSchema.parse(operator);
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM ${sqlTable('Organization')} WHERE "id" = ${organizationId}::uuid FOR UPDATE`;
    const organization = await tx.organization.update({ where: { id: organizationId }, data: { accessStatus: status } });
    // Revocation is permanent for existing keys; later approval never restores them.
    if (status === 'REVOKED') await tx.apiKey.updateMany({ where: { project: { organizationId }, status: 'ACTIVE' }, data: { status: 'REVOKED', revokedAt: new Date() } });
    await tx.accessAudit.create({ data: { organizationId, action: `ACCESS_${status}`, operator, metadata: {} } });
    return { id: organization.id, name: organization.name, accessStatus: status, monthlyRequestLimit: organization.monthlyRequestLimit };
  });
};

export const setQuota = async (organizationId: string, limit: number, operator: string, projectId?: string) => {
  quota.parse(limit); operatorSchema.parse(operator);
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM ${sqlTable('Organization')} WHERE "id" = ${organizationId}::uuid FOR UPDATE`;
    if (projectId) {
      const project = await tx.project.findFirst({ where: { id: projectId, organizationId } });
      if (!project) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Project not found');
      await tx.project.update({ where: { id: projectId }, data: { monthlyRequestLimit: limit } });
    } else await tx.organization.update({ where: { id: organizationId }, data: { monthlyRequestLimit: limit } });
    await tx.accessAudit.create({ data: { organizationId, action: 'QUOTA_CHANGED', operator, metadata: { limit, projectId: projectId ?? null } } });
    return { organizationId, projectId, monthlyRequestLimit: limit };
  });
};

export const setProjectAccess = async (projectId: string, status: 'ACTIVE' | 'ARCHIVED', operator: string) => {
  operatorSchema.parse(operator);
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId } });
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM ${sqlTable('Organization')} WHERE "id" = ${project.organizationId}::uuid FOR UPDATE`;
    const result = await tx.project.update({ where: { id: projectId }, data: { status, disabledByAdmin: status === 'ARCHIVED', archivedAt: status === 'ARCHIVED' ? new Date() : null } });
    await tx.accessAudit.create({ data: { organizationId: project.organizationId, action: `PROJECT_${status}`, operator, metadata: { projectId } } });
    return { id: result.id, status: result.status };
  });
};
