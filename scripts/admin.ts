import { z } from 'zod';
import { userInfo } from 'node:os';
import { setAccess, setQuota, setProjectAccess } from '../src/services/access-admin.service.js';
import { getAdminAnalytics, getAnalytics } from '../src/services/analytics.service.js';
import { prisma } from '../src/lib/prisma.js';
import { createApiKey, revokeApiKey } from '../src/services/api-key.service.js';
import { createOrganization, createProject } from '../src/services/organization.service.js';

const uuidSchema = z.string().uuid();
const modeSchema = z.enum(['TEST', 'LIVE']);

const print = (value: unknown): void => {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
};

const usage = (): never => {
  process.stderr.write([
    'LocalPrice operator CLI (trusted server/DB access only; never expose over HTTP)',
    '  npm run admin -- approve <organizationId>',
    '  npm run admin -- disable <organizationId>',
    '  npm run admin -- revoke-access <organizationId>',
    '  npm run admin -- quota <organizationId> <monthlyLimit> [projectId]',
    '  npm run admin -- project-status <projectId> <ACTIVE|ARCHIVED>',
    '  npm run admin -- organizations [cursor]',
    '  npm run admin -- analytics [organizationId]',
    '  npm run admin -- create-demo',
    '  npm run admin -- create-organization "Company Name"',
    '  npm run admin -- create-project <organizationId> "Project Name"',
    '  npm run admin -- create-key <projectId> <TEST|LIVE>',
    '  npm run admin -- revoke-key <apiKeyId>',
  ].join('\n') + '\n');
  process.exit(1);
};

const required = (value: string | undefined, label: string): string => {
  if (!value) throw new Error(`${label} is required`);
  return value;
};

const main = async (): Promise<void> => {
  const [command, ...args] = process.argv.slice(2);

  switch (command) {
    case 'approve':
    case 'disable':
    case 'revoke-access': {
      print(await setAccess(uuidSchema.parse(args[0]), command === 'approve' ? 'APPROVED' : command === 'disable' ? 'DISABLED' : 'REVOKED', userInfo().username));
      return;
    }
    case 'quota': {
      print(await setQuota(uuidSchema.parse(args[0]), z.coerce.number().int().min(0).max(10_000_000).parse(args[1]), userInfo().username, args[2] ? uuidSchema.parse(args[2]) : undefined));
      return;
    }
    case 'project-status': {
      print(await setProjectAccess(uuidSchema.parse(args[0]), z.enum(['ACTIVE', 'ARCHIVED']).parse(args[1]), userInfo().username));
      return;
    }
    case 'organizations': {
      print(await prisma.organization.findMany({ take: 100, ...(args[0] ? { cursor: { id: uuidSchema.parse(args[0]) }, skip: 1 } : {}), orderBy: { id: 'asc' },
        select: { id: true, name: true, createdAt: true, accessStatus: true, monthlyRequestLimit: true,
          memberships: { select: { role: true, user: { select: { id: true, name: true, email: true } } } },
          projects: { select: { id: true, name: true, status: true, monthlyRequestLimit: true } } } }));
      return;
    }
    case 'analytics': {
      print(args[0] ? await getAnalytics(uuidSchema.parse(args[0])) : await getAdminAnalytics());
      return;
    }
    case 'create-demo': {
      const organization = await createOrganization('Demo Company');
      const project = await createProject(organization.id, 'Demo Production');
      print({
        nextStep: 'Organization is PENDING. Explicitly approve it, then run create-key.',
        organization: { id: organization.id, name: organization.name },
        project: { id: project.id, name: project.name },
      });
      return;
    }
    case 'create-organization': {
      const organization = await createOrganization(required(args[0], 'organization name'));
      print({ id: organization.id, name: organization.name, createdAt: organization.createdAt });
      return;
    }
    case 'create-project': {
      const organizationId = uuidSchema.parse(required(args[0], 'organizationId'));
      const project = await createProject(organizationId, required(args[1], 'project name'));
      print({ id: project.id, organizationId: project.organizationId, name: project.name, createdAt: project.createdAt });
      return;
    }
    case 'create-key': {
      const projectId = uuidSchema.parse(required(args[0], 'projectId'));
      const mode = modeSchema.parse(required(args[1], 'mode').toUpperCase());
      const apiKey = await createApiKey(projectId, mode);
      print({
        warning: 'This complete API key is shown once. Store it in a secret manager.',
        ...apiKey,
      });
      return;
    }
    case 'revoke-key': {
      const apiKeyId = uuidSchema.parse(required(args[0], 'apiKeyId'));
      print(await revokeApiKey(apiKeyId));
      return;
    }
    default:
      usage();
  }
};

main()
  .catch((error: unknown) => {
    const message = error instanceof Error ? error.message : 'Unknown admin command failure';
    process.stderr.write(`Admin command failed: ${message}\n`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
