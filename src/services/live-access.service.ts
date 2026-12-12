import type { LiveAccessStatus, Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { sqlTable } from '../lib/sql-table.js';
import type { LiveDecisionInput, LiveRequestInput } from '../schemas/dashboard.schema.js';
import { AppError } from '../utils/app-error.js';
import { recordAuditEvent } from './audit.service.js';
import { notifyManagers, notifyPlatformOwner } from './notification.service.js';
import { readPricingConfig } from './pricing-strategy.service.js';

// LIVE keys charge real buyers, so each project needs the LocalPrice owner's approval first.
export const assertLiveAllowed = (liveStatus: LiveAccessStatus | undefined, mode: 'TEST' | 'LIVE') => {
  if (mode !== 'LIVE' || liveStatus === 'APPROVED') return;
  if (liveStatus === 'SUSPENDED') throw new AppError(403, 'LIVE_ACCESS_SUSPENDED', 'LIVE access for this project is paused. Contact LocalPrice support.');
  throw new AppError(403, 'LIVE_ACCESS_REQUIRED', 'This project is not approved for LIVE keys yet. Request LIVE access in the dashboard.');
};

const pricesReady = (pricingConfig: unknown) => {
  const config = readPricingConfig(pricingConfig);
  return Boolean(config.priceList) || config.legacy.sellerConstraints !== undefined;
};

const lockProject = async (tx: Prisma.TransactionClient, organizationId: string, projectId: string) => {
  await tx.$queryRaw`SELECT "id" FROM ${sqlTable('Organization')} WHERE "id" = ${organizationId}::uuid FOR UPDATE`;
  await tx.$queryRaw`SELECT "id" FROM ${sqlTable('Project')} WHERE "id" = ${projectId}::uuid FOR UPDATE`;
  const project = await tx.project.findFirst({ where: { id: projectId, organizationId }, include: { organization: { select: { accessStatus: true, name: true } } } });
  if (!project) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Project not found');
  return project;
};

export const getLiveAccess = async (organizationId: string, projectId: string) => {
  const project = await prisma.project.findFirst({
    where: { id: projectId, organizationId },
    select: { status: true, disabledByAdmin: true, pricingConfig: true, liveStatus: true, liveRequest: true, liveRequestedAt: true,
      liveDecidedAt: true, liveDecisionNote: true, requireBuyerCountry: true, organization: { select: { accessStatus: true } } },
  });
  if (!project) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Project not found');
  const verifiedTestQuotes = await prisma.quote.count({ where: { projectId, apiMode: 'TEST', firstVerifiedAt: { not: null } } });
  const checklist = {
    workspaceApproved: project.organization.accessStatus === 'APPROVED',
    pricesReady: pricesReady(project.pricingConfig),
    testCheckoutVerified: verifiedTestQuotes > 0,
  };
  return {
    status: project.liveStatus,
    request: project.liveRequest,
    requestedAt: project.liveRequestedAt?.toISOString() ?? null,
    decidedAt: project.liveDecidedAt?.toISOString() ?? null,
    note: project.liveDecisionNote,
    requireBuyerCountry: project.requireBuyerCountry,
    checklist,
    canRequest: (project.liveStatus === 'NOT_REQUESTED' || project.liveStatus === 'REJECTED')
      && checklist.workspaceApproved && checklist.pricesReady && project.status === 'ACTIVE' && !project.disabledByAdmin,
  };
};

export const requestLiveAccess = async (organizationId: string, projectId: string, input: LiveRequestInput, actorUserId: string) => {
  const project = await prisma.$transaction(async (tx) => {
    const current = await lockProject(tx, organizationId, projectId);
    if (current.organization.accessStatus !== 'APPROVED') throw new AppError(403, 'EARLY_ACCESS_REQUIRED', 'Your workspace must be approved before a project can go live');
    if (current.status !== 'ACTIVE' || current.disabledByAdmin) throw new AppError(403, 'PROJECT_ARCHIVED', 'Project is archived');
    if (current.liveStatus === 'REQUESTED') throw new AppError(409, 'LIVE_ACCESS_ALREADY_REQUESTED', 'LIVE access is already being reviewed');
    if (current.liveStatus === 'APPROVED') throw new AppError(409, 'LIVE_ACCESS_ALREADY_APPROVED', 'This project can already use LIVE keys');
    if (current.liveStatus === 'SUSPENDED') throw new AppError(403, 'LIVE_ACCESS_SUSPENDED', 'LIVE access for this project is paused. Contact LocalPrice support.');
    if (!pricesReady(current.pricingConfig)) throw new AppError(409, 'PRICES_NOT_READY', 'Publish your India prices before requesting LIVE access');
    return tx.project.update({
      where: { id: projectId },
      data: { liveStatus: 'REQUESTED', liveRequest: input, liveRequestedAt: new Date(), liveDecidedAt: null, liveDecisionNote: null },
      include: { organization: { select: { name: true } } },
    });
  });
  await recordAuditEvent({ actorUserId, organizationId, action: 'LIVE_ACCESS_REQUESTED', resourceType: 'PROJECT', resourceId: projectId, metadata: { website: input.website } });
  await notifyPlatformOwner({
    subject: `LIVE access requested: ${project.organization.name} / ${project.name}`,
    lines: [`Website: ${input.website}`, `What they sell: ${input.product}`, `Expected volume: ${input.monthlyVolume} quotes per month`, '', `Organization ID: ${organizationId}`, `Project ID: ${projectId}`],
    link: '/owner',
  });
  return getLiveAccess(organizationId, projectId);
};

const decisionCopy: Record<LiveDecisionInput['decision'], (project: string, note?: string) => { subject: string; lines: string[] }> = {
  APPROVED: (project) => ({ subject: `${project} is approved for LIVE`, lines: [
    `You can now create LIVE keys for ${project}.`, '', 'Before switching your checkout over: create a LIVE key, store it as a server secret, and verify every quote on your server before charging.',
  ] }),
  REJECTED: (project, note) => ({ subject: `LIVE access for ${project} needs changes`, lines: [
    `We could not approve LIVE access for ${project} yet.`, ...(note ? ['', `Reason: ${note}`] : []), '', 'You can fix this and request again from the API keys page. Reply to this email with any questions.',
  ] }),
  SUSPENDED: (project, note) => ({ subject: `LIVE access for ${project} is paused`, lines: [
    `LIVE keys for ${project} are paused. LIVE requests now return 403 LIVE_ACCESS_SUSPENDED; TEST keys still work.`, ...(note ? ['', `Reason: ${note}`] : []), '', 'Reply to this email to resolve it.',
  ] }),
};

// Owner decision. Suspending pauses LIVE keys without revoking them; approving again restores them.
export const decideLiveAccess = async (organizationId: string, projectId: string, input: LiveDecisionInput, operator: string) => {
  const project = await prisma.$transaction(async (tx) => {
    const current = await lockProject(tx, organizationId, projectId);
    const allowedFrom: Record<LiveDecisionInput['decision'], LiveAccessStatus[]> = {
      APPROVED: ['REQUESTED', 'SUSPENDED', 'REJECTED', 'NOT_REQUESTED'],
      REJECTED: ['REQUESTED'],
      SUSPENDED: ['APPROVED'],
    };
    if (!allowedFrom[input.decision].includes(current.liveStatus)) {
      throw new AppError(409, 'LIVE_ACCESS_STATE_CHANGED', `This project is ${current.liveStatus.toLowerCase().replace('_', ' ')}; reload and try again`);
    }
    const updated = await tx.project.update({
      where: { id: projectId },
      data: { liveStatus: input.decision, liveDecidedAt: new Date(), liveDecisionNote: input.note ?? null },
    });
    await tx.accessAudit.create({ data: { organizationId, action: `LIVE_${input.decision}`, operator, metadata: { projectId, note: input.note ?? null } } });
    return updated;
  });
  const copy = decisionCopy[input.decision](project.name, input.note);
  await notifyManagers(organizationId, { ...copy, link: '/app/api-keys' });
  return { id: project.id, liveStatus: project.liveStatus, liveDecidedAt: project.liveDecidedAt?.toISOString() ?? null, liveDecisionNote: project.liveDecisionNote };
};

// Owner queue: requests waiting for review, newest first, plus recently decided ones.
export const listLiveRequests = async () => {
  const projects = await prisma.project.findMany({
    where: { liveStatus: { in: ['REQUESTED', 'APPROVED', 'SUSPENDED', 'REJECTED'] } },
    orderBy: [{ liveRequestedAt: 'desc' }], take: 100,
    select: { id: true, name: true, organizationId: true, liveStatus: true, liveRequest: true, liveRequestedAt: true, liveDecidedAt: true, liveDecisionNote: true,
      pricingConfig: true, organization: { select: { name: true, accessStatus: true } } },
  });
  const verified = await prisma.quote.groupBy({
    by: ['projectId'], where: { projectId: { in: projects.map((project) => project.id) }, apiMode: 'TEST', firstVerifiedAt: { not: null } }, _count: { _all: true },
  });
  const order: Record<string, number> = { REQUESTED: 0, SUSPENDED: 1, APPROVED: 2, REJECTED: 3 };
  return projects.map(({ pricingConfig, ...project }) => ({
    ...project,
    liveRequestedAt: project.liveRequestedAt?.toISOString() ?? null,
    liveDecidedAt: project.liveDecidedAt?.toISOString() ?? null,
    pricesReady: pricesReady(pricingConfig),
    verifiedTestQuotes: verified.find((row) => row.projectId === project.id)?._count._all ?? 0,
  })).sort((left, right) => order[left.liveStatus]! - order[right.liveStatus]!);
};
