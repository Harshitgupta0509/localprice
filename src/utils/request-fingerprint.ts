import { createHash } from 'node:crypto';
const normalize = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(normalize);
  if (value !== null && typeof value === 'object') return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, entry]) => [key, normalize(entry)]),
  );
  return value;
};
export const fingerprintRequest = (payload: unknown): string => createHash('sha256').update(JSON.stringify(normalize(payload))).digest('hex');
