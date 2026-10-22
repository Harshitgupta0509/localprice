import { Prisma } from '@prisma/client';
import { env } from '../config/env.js';

// Prisma qualifies model queries, but raw SQL does not inherit the URL schema
// reliably through transaction poolers. Keep identifiers fixed and schema-safe.
const schema = new URL(env.DATABASE_URL).searchParams.get('schema') ?? 'public';
if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(schema)) throw new Error('Unsupported PostgreSQL schema identifier');
export const sqlTable = (name: 'Organization' | 'Project' | 'BusinessOperation' | 'OrganizationMembership' | 'User' | 'ApiKey' | 'Quote' | 'QuotaPeriod' | 'Feedback') =>
  Prisma.raw(`"${schema}"."${name}"`);
