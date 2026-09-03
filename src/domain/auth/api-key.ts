import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);
const KEY_ID_BYTES = 12;
const SECRET_BYTES = 32;
const SALT_BYTES = 16;
const HASH_BYTES = 64;

export type ApiMode = 'TEST' | 'LIVE';

export type ParsedApiKey = {
  mode: ApiMode;
  keyPrefix: string;
  secret: string;
};

export type GeneratedApiKey = {
  fullKey: string;
  keyPrefix: string;
  secretHash: string;
  secretSalt: string;
  mode: ApiMode;
};

const modeLabel = (mode: ApiMode): 'test' | 'live' => mode === 'TEST' ? 'test' : 'live';

export const hashApiKeySecret = async (secret: string, salt: string): Promise<string> => {
  const derived = await scryptAsync(secret, Buffer.from(salt, 'base64url'), HASH_BYTES) as Buffer;
  return derived.toString('base64url');
};

export const generateApiKey = async (mode: ApiMode): Promise<GeneratedApiKey> => {
  const keyId = randomBytes(KEY_ID_BYTES).toString('base64url');
  const secret = randomBytes(SECRET_BYTES).toString('base64url');
  const keyPrefix = `lp_${modeLabel(mode)}_${keyId}`;
  const secretSalt = randomBytes(SALT_BYTES).toString('base64url');
  const secretHash = await hashApiKeySecret(secret, secretSalt);

  return {
    fullKey: `${keyPrefix}_${secret}`,
    keyPrefix,
    secretHash,
    secretSalt,
    mode,
  };
};

export const parseApiKey = (value: string): ParsedApiKey | null => {
  const match = /^(lp_(test|live)_[A-Za-z0-9_-]{16})_([A-Za-z0-9_-]{43})$/.exec(value);
  if (!match) return null;

  return {
    mode: match[2] === 'test' ? 'TEST' : 'LIVE',
    keyPrefix: match[1] as string,
    secret: match[3] as string,
  };
};

export const verifyApiKeySecret = async (
  secret: string,
  storedHash: string,
  storedSalt: string,
): Promise<boolean> => {
  const suppliedHash = await hashApiKeySecret(secret, storedSalt);
  const suppliedBuffer = Buffer.from(suppliedHash, 'base64url');
  const storedBuffer = Buffer.from(storedHash, 'base64url');
  return suppliedBuffer.length === storedBuffer.length && timingSafeEqual(suppliedBuffer, storedBuffer);
};
