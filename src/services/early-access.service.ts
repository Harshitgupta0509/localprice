import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../utils/app-error.js';

export const calendarMonthPeriod = (now = new Date()) => ({
  periodStart: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)),
  periodEnd: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)),
});

export const assertApproved = (status: string | undefined): void => {
  if (status !== 'APPROVED') throw new AppError(403, 'EARLY_ACCESS_REQUIRED',
    'Organization access must be approved by a LocalPrice administrator', { accessStatus: status ?? 'PENDING' });
};

export const defaultQuota = () => env.EARLY_ACCESS_MONTHLY_REQUEST_LIMIT;

export const getQuota = async (organizationId: string, now = new Date()) => {
  const organization = await prisma.organization.findUniqueOrThrow({ where: { id: organizationId },
    select: { accessStatus: true, monthlyRequestLimit: true, projects: { select: { id: true, name: true, monthlyRequestLimit: true } } } });
  const period = calendarMonthPeriod(now);
  const rows = await prisma.quotaPeriod.findMany({ where: { organizationId, periodStart: period.periodStart } });
  const summary = (scope: string, limit: number) => {
    const used = rows.find(row => row.scopeKey === scope)?.used ?? 0;
    return { limit, used, remaining: Math.max(0, limit - used) };
  };
  return { accessStatus: organization.accessStatus, ...period,
    organization: summary('organization', organization.monthlyRequestLimit),
    projects: organization.projects.map(project => ({ id: project.id, name: project.name, ...summary(project.id, project.monthlyRequestLimit) })),
    rateLimit: { requests: env.RATE_LIMIT_REQUESTS, windowSeconds: env.RATE_LIMIT_WINDOW_SECONDS },
  };
};
