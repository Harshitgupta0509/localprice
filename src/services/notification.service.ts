import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';
import { sendEmail, type SendEmail } from '../lib/mailer.js';
import { prisma } from '../lib/prisma.js';

// Account emails to a workspace's owners and admins, and to the LocalPrice owner.
// Always best effort: a failed email is logged and never fails the action that caused it.
export type Notice = { subject: string; lines: string[]; link?: string };

const body = ({ lines, link }: Notice) => [...lines, ...(link ? ['', `${env.DASHBOARD_ORIGIN}${link}`] : [])].join('\n');

export const managerEmails = async (organizationId: string, db = prisma) => {
  const memberships = await db.organizationMembership.findMany({
    where: { organizationId, role: { in: ['OWNER', 'ADMIN'] } }, select: { user: { select: { email: true } } },
  });
  return memberships.map((membership) => membership.user.email);
};

export const notifyManagers = async (organizationId: string, notice: Notice, deliver: SendEmail = sendEmail) => {
  try {
    const to = await managerEmails(organizationId);
    await deliver({ to, subject: `LocalPrice: ${notice.subject}`, text: body(notice), replyTo: env.PLATFORM_ADMIN_EMAILS[0] });
  } catch (error) {
    logger.warn({ err: error, organizationId, subject: notice.subject }, 'Account email failed');
  }
};

export const notifyPlatformOwner = async (notice: Notice, deliver: SendEmail = sendEmail) => {
  try {
    await deliver({ to: env.PLATFORM_ADMIN_EMAILS, subject: `[Owner] ${notice.subject}`, text: body(notice) });
  } catch (error) {
    logger.warn({ err: error, subject: notice.subject }, 'Owner email failed');
  }
};
