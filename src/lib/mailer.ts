import { env } from '../config/env.js';
import { logger } from './logger.js';

export type Email = { to: string[]; subject: string; text: string; replyTo?: string };
export type SendEmail = (email: Email) => Promise<boolean>;

// Resend over HTTPS; no SDK dependency. Unconfigured environments log instead
// of sending, so development and tests never reach a real inbox.
export const sendEmail: SendEmail = async ({ to, subject, text, replyTo }) => {
  if (!to.length) return false;
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) {
    logger.info({ recipients: to.length, subject }, 'Email provider not configured; email not sent');
    return false;
  }
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env.EMAIL_FROM, to, subject, text, ...(replyTo ? { reply_to: replyTo } : {}) }),
    signal: AbortSignal.timeout(5_000),
  });
  if (!response.ok) throw new Error(`Email provider responded with HTTP ${response.status}`);
  return true;
};
