import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { pingRedis } from '../lib/redis.js';

export type ReadinessDependencies = {
  checkDatabase: () => Promise<unknown>;
  checkRedis: () => Promise<unknown>;
};

const defaultDependencies: ReadinessDependencies = {
  checkDatabase: () => prisma.$queryRaw(Prisma.sql`SELECT 1`),
  checkRedis: pingRedis,
};

export const checkReadiness = async (
  dependencies: ReadinessDependencies = defaultDependencies,
): Promise<boolean> => {
  const results = await Promise.allSettled([
    dependencies.checkDatabase(),
    dependencies.checkRedis(),
  ]);
  return results.every(({ status }) => status === 'fulfilled');
};
