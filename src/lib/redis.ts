import { createClient } from 'redis';
import { env } from '../config/env.js';
import { logger } from './logger.js';

export const redis = createClient({
  url: env.REDIS_URL,
  disableOfflineQueue: true,
  socket: {
    connectTimeout: env.REDIS_CONNECT_TIMEOUT_MS,
    // Retry on the next request via ensureRedisConnected, rather than leaving
    // an HTTP request queued behind an unbounded background reconnect loop.
    reconnectStrategy: false,
  },
});

let connectPromise: Promise<typeof redis> | null = null;

redis.on('error', (error) => {
  logger.error({ err: error }, 'Redis client error');
});

redis.on('reconnecting', () => {
  logger.warn('Redis client reconnecting');
});

export const ensureRedisConnected = async (): Promise<typeof redis> => {
  if (redis.isReady) return redis;
  if (!connectPromise) {
    connectPromise = redis.connect().finally(() => {
      connectPromise = null;
    });
  }
  await connectPromise;
  return redis;
};

export const pingRedis = async (): Promise<void> => {
  const client = await ensureRedisConnected();
  await client.ping();
};

export const disconnectRedis = async (): Promise<void> => {
  if (redis.isOpen) await redis.close();
};
