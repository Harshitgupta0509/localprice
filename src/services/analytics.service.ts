import { sqlTable } from '../lib/sql-table.js';
import { prisma } from '../lib/prisma.js';
import { calendarMonthPeriod, getQuota } from './early-access.service.js';

type Activity = { organizationId: string; projectId: string; day: Date; operation: string; pricingMode: string; sourceCurrency: string; productType: string | null; count: bigint | number };
export const summarizeLatency = (rows: { operation: string; count: number; latencyMsSum: number }[]) => {
  const totals: Record<string, { requests: number; totalMs: number }> = {};
  for (const row of rows) {
    const item = totals[row.operation] ??= { requests: 0, totalMs: 0 };
    item.requests += row.count;
    item.totalMs += row.latencyMsSum;
  }
  return Object.fromEntries(Object.entries(totals).map(([operation, item]) => [operation,
    { requests: item.requests, averageLatencyMs: item.requests ? item.totalMs / item.requests : 0 }]));
};
export const summarizeActivity = (rows: Activity[], now = new Date()) => {
  const mode: Record<string, number> = { LOCALIZED: 0, FX: 0 };
  const currencies: Record<string, number> = { USD: 0, EUR: 0, GBP: 0, CAD: 0, AUD: 0, SGD: 0, JPY: 0, KRW: 0, AED: 0 };
  const categories: Record<string, number> = {};
  const projects = new Map<string, { requests: number; creates: number; verifies: number; days: Set<string>; last: string }>();
  const organizations = new Map<string, Set<string>>();
  const daily: Record<string, number> = {};
  const weekly = new Map<string, Set<string>>();
  let creations = 0, verifications = 0, thisMonth = 0;
  for (const row of rows) {
    const n = Number(row.count), day = row.day.toISOString().slice(0, 10);
    const p = projects.get(row.projectId) ?? { requests: 0, creates: 0, verifies: 0, days: new Set<string>(), last: day };
    p.requests += n; p.days.add(day); if (day > p.last) p.last = day;
    if (row.operation === 'QUOTE_CREATE') { creations += n; p.creates += n; }
    if (row.operation === 'QUOTE_VERIFY') { verifications += n; p.verifies += n; }
    mode[row.pricingMode] = (mode[row.pricingMode] ?? 0) + n;
    currencies[row.sourceCurrency] = (currencies[row.sourceCurrency] ?? 0) + n;
    if (row.pricingMode === 'LOCALIZED' && row.productType) categories[row.productType] = (categories[row.productType] ?? 0) + n;
    projects.set(row.projectId, p);
    const orgDays = organizations.get(row.organizationId) ?? new Set<string>(); orgDays.add(day); organizations.set(row.organizationId, orgDays);
    daily[day] = (daily[day] ?? 0) + n;
    if (row.day >= calendarMonthPeriod(now).periodStart) thisMonth += n;
    const monday = new Date(row.day); monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7);
    const week = monday.toISOString().slice(0, 10), active = weekly.get(week) ?? new Set<string>(); active.add(row.projectId); weekly.set(week, active);
  }
  const activeOrReturning = (days: number, returning: boolean) => {
    const cutoff = new Date(now.getTime() - days * 86_400_000).toISOString().slice(0, 10);
    return [...organizations.values()].filter(dates => [...dates].some(d => d >= cutoff) && (!returning || [...dates].some(d => d < cutoff))).length;
  };
  const counts = [...projects.values()];
  const total = creations + verifications;
  return { totalOperations: total, creations, verifications, thisMonth,
    pricingModes: mode, localizedPercent: total ? (mode.LOCALIZED ?? 0) / total * 100 : 0, fxPercent: total ? (mode.FX ?? 0) / total * 100 : 0,
    currencies, categories, daily, activeProjects: projects.size,
    activeOrganizations7d: activeOrReturning(7, false), activeOrganizations30d: activeOrReturning(30, false),
    returningOrganizations7d: activeOrReturning(7, true), returningOrganizations30d: activeOrReturning(30, true),
    repeatProjects: { one: counts.filter(p => p.requests === 1).length, twoToTen: counts.filter(p => p.requests >= 2 && p.requests <= 10).length, overTen: counts.filter(p => p.requests > 10).length },
    activeProjectsByWeek: Object.fromEntries([...weekly].map(([week, active]) => [week, active.size])),
    projectActivity: [...projects].map(([projectId, p]) => ({ projectId, requests: p.requests, creations: p.creates, verifications: p.verifies, activeDays: p.days.size, lastActivity: p.last })),
    funnel: { firstQuote: counts.filter(p => p.creates > 0).length, multipleQuotes: counts.filter(p => p.creates > 1).length,
      verified: counts.filter(p => p.verifies > 0).length, repeatedVerification: counts.filter(p => p.verifies > 1).length },
  };
};

// Windowed, server-side aggregation: never load raw request bodies or secrets.
export const getAnalytics = async (organizationId?: string, now = new Date()) => {
  const start = new Date(now.getTime() - 90 * 86_400_000); start.setUTCHours(0, 0, 0, 0);
  const scope = organizationId ?? null;
  const rows = await prisma.$queryRaw<Activity[]>`
    SELECT p."organizationId", o."projectId", date_trunc('day', o."createdAt" AT TIME ZONE 'UTC') AS day,
      o.operation, o."pricingMode", o."sourceCurrency", o."productType", COUNT(*) AS count
    FROM ${sqlTable('BusinessOperation')} o JOIN ${sqlTable('Project')} p ON p.id = o."projectId"
    WHERE o."createdAt" >= ${start} AND (${scope}::uuid IS NULL OR p."organizationId" = ${scope}::uuid)
    GROUP BY p."organizationId", o."projectId", day, o.operation, o."pricingMode", o."sourceCurrency", o."productType"`;
  const whereProject = organizationId ? { organizationId } : {};
  const whereQuote = { project: whereProject, createdAt: { gte: start } };
  const [http, quotes, verified, expiredUnverified, projects, keys, feedback, quota, recent] = await Promise.all([
    prisma.requestMetricDaily.findMany({ where: { ...(organizationId ? { organizationId } : {}), date: { gte: start } } }),
    prisma.quote.count({ where: whereQuote }),
    prisma.quote.count({ where: { ...whereQuote, firstVerifiedAt: { not: null } } }),
    prisma.quote.count({ where: { ...whereQuote, firstVerifiedAt: null, expiresAt: { lte: now } } }),
    prisma.project.count({ where: whereProject }),
    prisma.apiKey.count({ where: { project: whereProject } }),
    prisma.feedback.findMany({ where: organizationId ? { organizationId } : {}, orderBy: { createdAt: 'desc' }, take: 50 }),
    organizationId ? getQuota(organizationId, now) : Promise.resolve(null),
    prisma.businessOperation.findMany({ where: { project: whereProject }, orderBy: { createdAt: 'desc' }, take: 20,
      select: { id: true, projectId: true, operation: true, pricingMode: true, sourceCurrency: true, apiMode: true, createdAt: true } }),
  ]);
  const requests = http.reduce((sum, row) => sum + row.count, 0);
  const success = http.filter(row => ['SUCCESS', 'REPLAY'].includes(row.outcome)).reduce((sum, row) => sum + row.count, 0);
  const outcomes: Record<string, number> = {};
  for (const row of http) outcomes[row.outcome] = (outcomes[row.outcome] ?? 0) + row.count;
  const activity = summarizeActivity(rows, now);
  return { windowStart: start, ...activity, quota, totalProjects: projects, totalApiKeys: keys,
    quoteBehavior: { created: quotes, uniqueVerified: verified, expiredUnverified, verificationRate: quotes ? verified / quotes * 100 : 0,
      retrieved: http.filter(row => row.operation === 'QUOTE_RETRIEVE' && row.outcome === 'SUCCESS').reduce((sum, row) => sum + row.count, 0) },
    http: { requests, success, errors: requests - success, errorRate: requests ? (requests - success) / requests * 100 : 0,
      averageLatencyMs: requests ? http.reduce((sum, row) => sum + row.latencyMsSum, 0) / requests : 0, latencyByOperation: summarizeLatency(http), outcomes },
    recent, feedback,
  };
};

export const getAdminAnalytics = async () => {
  const [analytics, users, organizations, approvedOrganizations, activeProjects, usersInActiveOrganizations] = await Promise.all([
    getAnalytics(), prisma.user.count(), prisma.organization.count(), prisma.organization.count({ where: { accessStatus: 'APPROVED' } }),
    prisma.project.count({ where: { status: 'ACTIVE' } }),
    prisma.user.count({ where: { memberships: { some: { organization: { projects: { some: { operations: { some: {} } } } } } } } }),
  ]);
  return { adoption: { users, organizations, approvedOrganizations, activeProjects, usersInActiveOrganizations }, ...analytics };
};
