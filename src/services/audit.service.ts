import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';

export const recordAuditEvent = async (input: {
  actorUserId: string;
  organizationId: string;
  action: string;
  resourceType: string;
  resourceId: string;
  metadata?: Prisma.InputJsonValue;
}) => prisma.auditEvent.create({ data: input });
