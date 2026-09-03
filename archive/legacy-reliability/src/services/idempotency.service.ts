import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { env } from '../config/env.js';
import { ensureRedisConnected } from '../lib/redis.js';
import type { AuthContext } from '../types/auth-context.js';
import { AppError } from '../utils/app-error.js';

const processingRecordSchema = z.object({
  state: z.literal('processing'),
  fingerprint: z.string().length(64),
  token: z.string().uuid(),
  createdAt: z.string().datetime(),
});

const completedRecordSchema = z.object({
  state: z.literal('completed'),
  fingerprint: z.string().length(64),
  statusCode: z.number().int().min(200).max(599),
  body: z.unknown(),
  createdAt: z.string().datetime(),
});

const storedRecordSchema = z.discriminatedUnion('state', [processingRecordSchema, completedRecordSchema]);
type StoredRecord = z.infer<typeof storedRecordSchema>;

export type IdempotentHttpResult<T> = {
  statusCode: number;
  body: T;
  replayed: boolean;
};

export type IdempotencyStore = {
  acquire(key: string, value: string, ttlSeconds: number): Promise<boolean>;
  get(key: string): Promise<string | null>;
  complete(key: string, token: string, value: string, ttlSeconds: number): Promise<boolean>;
  release(key: string, token: string): Promise<void>;
};

const completeScript = `
local current = redis.call('GET', KEYS[1])
if not current then return 0 end
local decoded = cjson.decode(current)
if decoded.state ~= 'processing' or decoded.token ~= ARGV[1] then return 0 end
redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3])
return 1
`;

const releaseScript = `
local current = redis.call('GET', KEYS[1])
if not current then return 0 end
local decoded = cjson.decode(current)
if decoded.state == 'processing' and decoded.token == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`;

const redisIdempotencyStore: IdempotencyStore = {
  async acquire(key, value, ttlSeconds) {
    const client = await ensureRedisConnected();
    return (await client.set(key, value, { NX: true, EX: ttlSeconds })) === 'OK';
  },
  async get(key) {
    const client = await ensureRedisConnected();
    return client.get(key);
  },
  async complete(key, token, value, ttlSeconds) {
    const client = await ensureRedisConnected();
    const result = await client.eval(completeScript, {
      keys: [key],
      arguments: [token, value, ttlSeconds.toString()],
    });
    return Number(result) === 1;
  },
  async release(key, token) {
    const client = await ensureRedisConnected();
    await client.eval(releaseScript, { keys: [key], arguments: [token] });
  },
};

const normalize = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(normalize);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, entry]) => [key, normalize(entry)]),
    );
  }
  return value;
};

export const fingerprintRequest = (payload: unknown): string =>
  createHash('sha256').update(JSON.stringify(normalize(payload))).digest('hex');

export const idempotencyRedisKey = (auth: AuthContext, idempotencyKey: string): string => {
  const keyHash = createHash('sha256').update(idempotencyKey).digest('hex');
  return `idem:${auth.projectId}:${auth.apiMode}:quote:${keyHash}`;
};

const parseRecord = (value: string): StoredRecord => {
  try {
    return storedRecordSchema.parse(JSON.parse(value));
  } catch {
    throw new AppError(503, 'IDEMPOTENCY_SERVICE_UNAVAILABLE', 'Idempotency state is temporarily unavailable');
  }
};

const wait = (milliseconds: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

export class IdempotencyCoordinator {
  constructor(private readonly store: IdempotencyStore = redisIdempotencyStore) {}

  async execute<T>(options: {
    auth: AuthContext;
    idempotencyKey: string;
    payload: unknown;
    operation: () => Promise<{ statusCode: number; body: T }>;
  }): Promise<IdempotentHttpResult<T>> {
    const redisKey = idempotencyRedisKey(options.auth, options.idempotencyKey);
    const fingerprint = fingerprintRequest(options.payload);
    const token = randomUUID();
    const processingRecord = JSON.stringify({
      state: 'processing',
      fingerprint,
      token,
      createdAt: new Date().toISOString(),
    });

    let acquired: boolean;
    try {
      acquired = await this.store.acquire(redisKey, processingRecord, env.IDEMPOTENCY_LOCK_TTL_SECONDS);
    } catch {
      throw new AppError(
        503,
        'IDEMPOTENCY_SERVICE_UNAVAILABLE',
        'Idempotency guarantees are temporarily unavailable',
      );
    }

    if (acquired) {
      try {
        const result = await options.operation();
        const completed = JSON.stringify({
          state: 'completed',
          fingerprint,
          statusCode: result.statusCode,
          body: result.body,
          createdAt: new Date().toISOString(),
        });
        const finalized = await this.store.complete(
          redisKey,
          token,
          completed,
          env.IDEMPOTENCY_TTL_SECONDS,
        );
        if (!finalized) {
          throw new AppError(
            503,
            'IDEMPOTENCY_SERVICE_UNAVAILABLE',
            'Unable to finalize the idempotent response safely',
          );
        }
        return { ...result, replayed: false };
      } catch (error) {
        await this.store.release(redisKey, token).catch(() => undefined);
        throw error;
      }
    }

    const deadline = Date.now() + env.IDEMPOTENCY_WAIT_TIMEOUT_MS;
    do {
      let storedValue: string | null;
      try {
        storedValue = await this.store.get(redisKey);
      } catch {
        throw new AppError(503, 'IDEMPOTENCY_SERVICE_UNAVAILABLE', 'Idempotency state is temporarily unavailable');
      }

      if (!storedValue) {
        return this.execute(options);
      }
      const record = parseRecord(storedValue);
      if (record.fingerprint !== fingerprint) {
        throw new AppError(
          409,
          'IDEMPOTENCY_KEY_CONFLICT',
          'Idempotency key was already used with a different request',
        );
      }
      if (record.state === 'completed') {
        return { statusCode: record.statusCode, body: record.body as T, replayed: true };
      }
      await wait(25);
    } while (Date.now() < deadline);

    throw new AppError(409, 'IDEMPOTENCY_REQUEST_IN_PROGRESS', 'An identical request is still processing');
  }
}

export const idempotencyCoordinator = new IdempotencyCoordinator();
