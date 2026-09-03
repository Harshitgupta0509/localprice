import { PrismaClient } from '@prisma/client';

declare global {
  // eslint-disable-next-line no-var
  var localPricePrisma: PrismaClient | undefined;
}

export const prisma = globalThis.localPricePrisma ?? new PrismaClient();

if (process.env.NODE_ENV !== 'production') {
  globalThis.localPricePrisma = prisma;
}
