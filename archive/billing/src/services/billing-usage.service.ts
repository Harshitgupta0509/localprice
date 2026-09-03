import type { BillingUsagePeriod } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import type { AuthContext } from '../types/auth-context.js';
import { AppError } from '../utils/app-error.js';
import { calculateOverage } from '../config/plans.js';
import { resolveBillingPolicy, type BillingPolicy } from './billing-policy.service.js';

export type BillingUsageStore = {
  ensurePeriod(policy: BillingPolicy): Promise<BillingUsagePeriod>;
  reserve(periodId: string, enforceLimit: boolean): Promise<boolean>;
  complete(periodId: string): Promise<void>;
  release(periodId: string): Promise<void>;
};

const prismaUsageStore: BillingUsageStore = {
  ensurePeriod: (policy) => prisma.billingUsagePeriod.upsert({
    where: { organizationId_mode_periodStart: { organizationId: policy.organizationId, mode: policy.mode, periodStart: policy.periodStart } },
    create: {
      organizationId: policy.organizationId,
      subscriptionId: policy.subscriptionId,
      mode: policy.mode,
      periodStart: policy.periodStart,
      periodEnd: policy.periodEnd,
      includedRequests: policy.includedRequests,
    },
    update: {
      subscriptionId: policy.subscriptionId,
      periodEnd: policy.periodEnd,
      includedRequests: policy.includedRequests,
    },
  }),
  async reserve(periodId, enforceLimit) {
    if (!enforceLimit) {
      await prisma.billingUsagePeriod.update({ where: { id: periodId }, data: { reservedRequests: { increment: 1 } } });
      return true;
    }
    const rows = await prisma.$queryRaw<Array<{ id: string }>>`
      UPDATE "BillingUsagePeriod"
      SET "reservedRequests" = "reservedRequests" + 1, "updatedAt" = CURRENT_TIMESTAMP
      WHERE "id" = ${periodId}::uuid
        AND "consumedRequests" + "reservedRequests" < "includedRequests"
      RETURNING "id"
    `;
    return rows.length === 1;
  },
  async complete(periodId) {
    await prisma.$executeRaw`
      UPDATE "BillingUsagePeriod"
      SET "reservedRequests" = GREATEST("reservedRequests" - 1, 0),
          "consumedRequests" = "consumedRequests" + 1,
          "overageRequests" = GREATEST("consumedRequests" + 1 - "includedRequests", 0),
          "updatedAt" = CURRENT_TIMESTAMP
      WHERE "id" = ${periodId}::uuid
    `;
  },
  async release(periodId) {
    await prisma.billingUsagePeriod.updateMany({
      where: { id: periodId, reservedRequests: { gt: 0 } },
      data: { reservedRequests: { decrement: 1 } },
    });
  },
};

export class BillingUsageEnforcer {
  constructor(
    private readonly store: BillingUsageStore = prismaUsageStore,
    private readonly policyResolver: (auth: AuthContext, now?: Date) => Promise<BillingPolicy> = resolveBillingPolicy,
  ) {}

  async execute<T>(auth: AuthContext, operation: () => Promise<T>): Promise<T> {
    const policy = await this.policyResolver(auth);
    const period = await this.store.ensurePeriod(policy);
    const reserved = await this.store.reserve(period.id, !policy.allowsOverage);
    if (!reserved) {
      throw new AppError(402, 'PLAN_LIMIT_REACHED', `${policy.mode === 'TEST' ? 'TEST sandbox' : policy.plan} request limit reached`);
    }
    try {
      const result = await operation();
      await this.store.complete(period.id);
      return result;
    } catch (error) {
      await this.store.release(period.id).catch(() => undefined);
      throw error;
    }
  }
}

export const billingUsageEnforcer = new BillingUsageEnforcer();

export const summarizeBillingUsage = (usage: Pick<BillingUsagePeriod, 'consumedRequests' | 'includedRequests'>) => {
  const overage = calculateOverage(usage.consumedRequests, usage.includedRequests);
  const percentUsed = usage.includedRequests === 0 ? 100 : Math.round((usage.consumedRequests / usage.includedRequests) * 10_000) / 100;
  const threshold = percentUsed >= 100 ? 'OVERAGE_STARTED' : percentUsed >= 80 ? 'EIGHTY_PERCENT' : percentUsed >= 50 ? 'FIFTY_PERCENT' : null;
  return { consumedRequests: usage.consumedRequests, includedRequests: usage.includedRequests, percentUsed, threshold, ...overage };
};
