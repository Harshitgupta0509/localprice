import { Prisma } from '@prisma/client';
import type { ApiKey } from '@prisma/client';
import { generateApiKey, parseApiKey, verifyApiKeySecret } from '../domain/auth/api-key.js';
import type { ApiMode } from '../domain/auth/api-key.js';
import { sqlTable } from '../lib/sql-table.js';
import { prisma } from '../lib/prisma.js';
import type { AuthContext } from '../types/auth-context.js';
import { AppError } from '../utils/app-error.js';

import { ipAllowed } from '../domain/auth/ip-allowlist.js';
import { assertApproved } from './early-access.service.js';
import { assertLiveAllowed } from './live-access.service.js';

const MAX_KEY_ID_ATTEMPTS = 3;

export type ApiKeyMetadata = {
  id: string;
  projectId: string;
  prefix: string;
  mode: ApiMode;
  status: 'ACTIVE' | 'REVOKED';
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
};

export type CreatedApiKey = ApiKeyMetadata & {
  key: string;
};

const toMetadata = (apiKey: ApiKey): ApiKeyMetadata => ({
  id: apiKey.id,
  projectId: apiKey.projectId,
  prefix: apiKey.keyPrefix,
  mode: apiKey.mode,
  status: apiKey.status,
  createdAt: apiKey.createdAt.toISOString(),
  lastUsedAt: apiKey.lastUsedAt?.toISOString() ?? null,
  revokedAt: apiKey.revokedAt?.toISOString() ?? null,
});

const isPrefixCollision = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError
  && error.code === 'P2002'
  && Array.isArray(error.meta?.target)
  && error.meta.target.includes('keyPrefix');

export const createApiKey = async (projectId: string, mode: ApiMode): Promise<CreatedApiKey> => {
  const project = await prisma.project.findUnique({ where: { id: projectId }, include: { organization: true } });
  if (!project) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'Project not found');
  assertApproved(project.organization.accessStatus);
  if (project.status !== 'ACTIVE' || project.disabledByAdmin) throw new AppError(403, 'PROJECT_ARCHIVED', 'Project is archived');
  assertLiveAllowed(project.liveStatus, mode);

  for (let attempt = 0; attempt < MAX_KEY_ID_ATTEMPTS; attempt += 1) {
    const generated = await generateApiKey(mode);
    try {
      const apiKey = await prisma.$transaction(async tx => {
        await tx.$queryRaw`SELECT "id" FROM ${sqlTable('Organization')} WHERE "id" = ${project.organizationId}::uuid FOR UPDATE`;
        await tx.$queryRaw`SELECT "id" FROM ${sqlTable('Project')} WHERE "id" = ${projectId}::uuid FOR UPDATE`;
        const current = await tx.project.findUniqueOrThrow({ where: { id: projectId }, include: { organization: true } });
        assertApproved(current.organization.accessStatus);
        if (current.status !== 'ACTIVE' || current.disabledByAdmin) throw new AppError(403, 'PROJECT_ARCHIVED', 'Project is archived');
        assertLiveAllowed(current.liveStatus, mode);
        return tx.apiKey.create({
        data: {
          projectId,
          keyPrefix: generated.keyPrefix,
          secretHash: generated.secretHash,
          secretSalt: generated.secretSalt,
          mode,
        },
        });
      });
      return { ...toMetadata(apiKey), key: generated.fullKey };
    } catch (error) {
      if (!isPrefixCollision(error)) throw error;
    }
  }

  throw new AppError(500, 'API_KEY_GENERATION_FAILED', 'Unable to allocate a secure API key');
};

export const revokeApiKey = async (apiKeyId: string, revokedAt: Date = new Date()): Promise<ApiKeyMetadata> => {
  const existing = await prisma.apiKey.findUnique({ where: { id: apiKeyId } });
  if (!existing) throw new AppError(404, 'RESOURCE_NOT_FOUND', 'API key not found');

  if (existing.status === 'REVOKED') return toMetadata(existing);
  const revoked = await prisma.apiKey.update({
    where: { id: apiKeyId },
    data: { status: 'REVOKED', revokedAt },
  });
  return toMetadata(revoked);
};

// clientIp is only checked when the key has an allow-list.
export const authenticateApiKey = async (rawKey: string, clientIp?: string): Promise<AuthContext> => {
  const parsed = parseApiKey(rawKey);
  if (!parsed) throw new AppError(401, 'API_KEY_INVALID', 'API key is invalid');

  const record = await prisma.apiKey.findUnique({
    where: { keyPrefix: parsed.keyPrefix },
    include: { project: { include: { organization: { select: { accessStatus: true } } } } },
  });
  if (!record || record.mode !== parsed.mode) {
    throw new AppError(401, 'API_KEY_INVALID', 'API key is invalid');
  }

  const secretMatches = await verifyApiKeySecret(parsed.secret, record.secretHash, record.secretSalt);
  if (!secretMatches) throw new AppError(401, 'API_KEY_INVALID', 'API key is invalid');
  if (record.status === 'REVOKED') {
    throw new AppError(401, 'API_KEY_REVOKED', 'API key has been revoked');
  }
  if (record.project.status === 'ARCHIVED' || record.project.disabledByAdmin) {
    throw new AppError(401, 'PROJECT_ARCHIVED', 'The project is archived');
  }

  assertApproved(record.project.organization?.accessStatus);
  assertLiveAllowed(record.project.liveStatus, record.mode);
  if (!ipAllowed(record.allowedIps ?? [], clientIp)) {
    throw new AppError(403, 'API_KEY_IP_NOT_ALLOWED', 'This API key cannot be used from this IP address', { ip: clientIp ?? null });
  }
  return {
    organizationId: record.project.organizationId,
    projectId: record.projectId,
    apiKeyId: record.id,
    apiMode: record.mode,
  };
};

export const updateLastUsedAt = async (apiKeyId: string, usedAt: Date = new Date()): Promise<void> => {
  await prisma.apiKey.update({ where: { id: apiKeyId }, data: { lastUsedAt: usedAt } });
};
