import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);
const HASH_BYTES = 64;

export const hashPassword = async (password: string, salt?: string) => {
  const passwordSalt = salt ?? randomBytes(16).toString('base64url');
  const hash = await scryptAsync(password, Buffer.from(passwordSalt, 'base64url'), HASH_BYTES) as Buffer;
  return { passwordHash: hash.toString('base64url'), passwordSalt };
};

export const verifyPassword = async (password: string, storedHash: string, salt: string): Promise<boolean> => {
  const { passwordHash } = await hashPassword(password, salt);
  const supplied = Buffer.from(passwordHash, 'base64url');
  const stored = Buffer.from(storedHash, 'base64url');
  return supplied.length === stored.length && timingSafeEqual(supplied, stored);
};

export const createOpaqueToken = (): string => randomBytes(32).toString('base64url');
export const hashOpaqueToken = (token: string): string => createHash('sha256').update(token).digest('hex');

export const safeTokenMatches = (token: string, storedHash: string): boolean => {
  const supplied = Buffer.from(hashOpaqueToken(token), 'hex');
  const stored = Buffer.from(storedHash, 'hex');
  return supplied.length === stored.length && timingSafeEqual(supplied, stored);
};
