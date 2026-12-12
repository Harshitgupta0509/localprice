import { logger } from '../lib/logger.js';
import { prisma } from '../lib/prisma.js';
import { notifyManagers } from './notification.service.js';
import { getPriceListDrift, markDriftNotified, readPricingConfig } from './pricing-strategy.service.js';

const rupees = (value: string) => `₹${Number(value).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

// Daily check: when exchange rates move past a project's threshold since it last published,
// email its owners and admins once. Prices never change on their own; publishing is their call.
export const runRepricingCheck = async (now = new Date()) => {
  const projects = await prisma.project.findMany({
    where: { status: 'ACTIVE', disabledByAdmin: false, organization: { accessStatus: 'APPROVED' } },
    select: { id: true, name: true, organizationId: true, pricingConfig: true },
  });
  const summary = { checked: 0, notified: 0, failed: 0 };
  for (const project of projects) {
    const priceList = readPricingConfig(project.pricingConfig).priceList;
    if (!priceList || priceList.driftNotifiedAt) continue;
    summary.checked += 1;
    try {
      const drift = await getPriceListDrift(project.id);
      if (!drift.published || Number(drift.largestChangePercent) < Number(drift.thresholdPercent)) continue;
      // Claim first, so two overlapping runs cannot both email.
      if (!await markDriftNotified(project.id, priceList.hash, now)) continue;
      const changes = drift.diff.filter((row) => row.change !== null && row.change !== '0.00');
      const names = new Map(priceList.plans.map((plan) => [plan.planId, plan.name]));
      await notifyManagers(project.organizationId, {
        subject: `Exchange rates moved ${drift.largestChangePercent}% for ${project.name}`,
        lines: [
          `Since you published on ${priceList.publishedAt.slice(0, 10)}, exchange rates moved ${drift.largestChangePercent}%, past your ${drift.thresholdPercent}% threshold.`,
          '',
          ...(changes.length
            ? ['If you publish again, these India prices change:', ...changes.map((row) => `  ${names.get(row.planId) ?? row.planId}: ${rupees(row.published ?? '0')} → ${rupees(row.next)}`)]
            : ['Your India prices would stay the same after rounding.']),
          ...(drift.conflict ? ['', `Note: ${drift.conflict}`] : []),
          '',
          'Nothing changes until you publish. Checkout keeps charging the published prices.',
        ],
        link: '/app/pricing',
      });
      summary.notified += 1;
    } catch (error) {
      summary.failed += 1;
      logger.warn({ err: error, projectId: project.id }, 'Re-pricing check failed for project');
    }
  }
  logger.info(summary, 'Re-pricing check finished');
  return summary;
};
