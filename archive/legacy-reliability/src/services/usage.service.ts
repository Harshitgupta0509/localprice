import type { AuthContext } from '../types/auth-context.js';
import { prisma } from '../lib/prisma.js';

export type UsageOperation = 'QUOTE_CREATE' | 'QUOTE_RETRIEVE' | 'QUOTE_VERIFY';

const utcDay = (date: Date): Date => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));

export const recordApiUsage = async (auth: AuthContext, operation: UsageOperation, now = new Date()) => {
  const date = utcDay(now);
  const field = operation === 'QUOTE_CREATE'
    ? 'quoteRequests'
    : operation === 'QUOTE_RETRIEVE'
      ? 'quoteRetrievalRequests'
      : 'verificationRequests';
  return prisma.apiUsageDaily.upsert({
    where: { projectId_date_apiMode: { projectId: auth.projectId, date, apiMode: auth.apiMode } },
    create: {
      projectId: auth.projectId,
      date,
      apiMode: auth.apiMode,
      totalRequests: 1,
      [field]: 1,
    },
    update: {
      totalRequests: { increment: 1 },
      [field]: { increment: 1 },
    },
  });
};
