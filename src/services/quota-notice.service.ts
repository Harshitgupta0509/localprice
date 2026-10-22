import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';
import { sendEmail, type SendEmail } from '../lib/mailer.js';
import { prisma } from '../lib/prisma.js';

export type QuotaNotice = {
  level: 'WARNING' | 'EXHAUSTED';
  scope: 'organization' | 'project';
  projectId?: string;
  limit: number;
  used: number;
  resetsAt: Date;
};

export const QUOTA_WARNING_RATIO = 0.8;
export const quotaWarningThreshold = (limit: number) => Math.ceil(limit * QUOTA_WARNING_RATIO);

// Which not-yet-sent notices reaching `used` claims. A single operation that
// crosses both thresholds (tiny limits) claims both but sends only EXHAUSTED.
export const crossedThresholds = (used: number, limit: number, sent: { warning: boolean; exhausted: boolean }) => ({
  warning: !sent.warning && limit > 0 && used >= quotaWarningThreshold(limit),
  exhausted: !sent.exhausted && limit > 0 && used >= limit,
});

export const describeQuotaNotice = (notice: QuotaNotice, organizationName: string, projectName?: string) => {
  const subject = notice.scope === 'project' ? `project "${projectName ?? notice.projectId}" in ${organizationName}` : organizationName;
  const percent = Math.min(100, Math.floor((notice.used / Math.max(1, notice.limit)) * 100));
  const resets = notice.resetsAt.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
  const exhausted = notice.level === 'EXHAUSTED';
  return {
    subject: exhausted ? `LocalPrice: ${subject} has reached its free monthly quota` : `LocalPrice: ${subject} has used ${percent}% of its free monthly quota`,
    text: [
      `${subject} has used ${notice.used.toLocaleString('en-US')} of ${notice.limit.toLocaleString('en-US')} free API operations this month (${percent}%).`,
      '',
      exhausted
        ? `Quote creation and verification now return HTTP 429 QUOTA_EXCEEDED until the quota resets at ${resets}.`
        : `When the limit is reached, quote creation and verification return HTTP 429 QUOTA_EXCEEDED until the quota resets at ${resets}.`,
      '',
      'Need a higher limit? Reply to this email and tell us about your product and expected volume.',
      '',
      `View usage: ${env.DASHBOARD_ORIGIN}/app/usage`,
    ].join('\n'),
  };
};

// Runs after the quota transaction commits. Delivery failures are logged and
// never fail the API request; the dashboard banner remains the fallback.
export const sendQuotaNotices = async (organizationId: string, notices: QuotaNotice[], deliver: SendEmail = sendEmail, db = prisma) => {
  if (!notices.length) return;
  try {
    const organization = await db.organization.findUnique({
      where: { id: organizationId },
      select: {
        name: true,
        memberships: { where: { role: { in: ['OWNER', 'ADMIN'] } }, select: { user: { select: { email: true } } } },
        projects: { where: { id: { in: notices.flatMap(notice => notice.projectId ? [notice.projectId] : []) } }, select: { id: true, name: true } },
      },
    });
    if (!organization) return;
    const customers = organization.memberships.map(membership => membership.user.email);
    const replyTo = env.PLATFORM_ADMIN_EMAILS[0];
    for (const notice of notices) {
      const projectName = organization.projects.find(project => project.id === notice.projectId)?.name;
      const { subject, text } = describeQuotaNotice(notice, organization.name, projectName);
      await deliver({ to: customers, subject, text, replyTo });
      if (notice.level === 'EXHAUSTED') await deliver({ to: env.PLATFORM_ADMIN_EMAILS, subject: `[Owner] ${subject}`, text: `Organization ID: ${organizationId}\n\n${text}` });
      logger.info({ organizationId, level: notice.level, scope: notice.scope, used: notice.used, limit: notice.limit }, 'Quota notice processed');
    }
  } catch (error) {
    logger.warn({ err: error, organizationId }, 'Quota notice delivery failed');
  }
};
