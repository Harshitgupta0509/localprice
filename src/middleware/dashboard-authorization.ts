import type { RequestHandler } from 'express';
import { prisma } from '../lib/prisma.js';
import type { DashboardRole } from '../types/dashboard-auth-context.js';
import { AppError } from '../utils/app-error.js';

export const requireOrganizationRole = (...allowedRoles: DashboardRole[]): RequestHandler =>
  async (request, _response, next) => {
    try {
      const organizationId = request.params.organizationId as string;
      const membership = await prisma.organizationMembership.findUnique({
        where: { userId_organizationId: { userId: request.dashboardAuth.userId, organizationId } },
      });
      if (!membership) return next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Organization not found'));
      if (allowedRoles.length > 0 && !allowedRoles.includes(membership.role)) {
        return next(new AppError(403, 'INSUFFICIENT_ROLE', 'Your organization role cannot perform this action'));
      }
      request.dashboardOrganization = { organizationId, role: membership.role };
      next();
    } catch (error) {
      next(error);
    }
  };

export const requireProjectInOrganization: RequestHandler = async (request, _response, next) => {
  try {
    const project = await prisma.project.findFirst({
      where: {
        id: request.params.projectId as string,
        organizationId: request.dashboardOrganization.organizationId,
      },
      select: { id: true },
    });
    if (!project) return next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Project not found'));
    next();
  } catch (error) {
    next(error);
  }
};
