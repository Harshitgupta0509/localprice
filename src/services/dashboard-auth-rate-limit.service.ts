import { createHash } from 'node:crypto';
import { env } from '../config/env.js';
import { ensureRedisConnected } from '../lib/redis.js';
import { AppError } from '../utils/app-error.js';

export type DashboardAuthRateLimitStore = {
  increment(key: string, windowSeconds: number): Promise<{ count: number; ttl: number }>;
};

const incrementScript = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return {count, redis.call('TTL', KEYS[1])}
`;

const redisStore: DashboardAuthRateLimitStore = {
  async increment(key, windowSeconds) {
    const client = await ensureRedisConnected();
    const result = await client.eval(incrementScript, { keys: [key], arguments: [String(windowSeconds)] }) as number[];
    return { count: Number(result[0]), ttl: Math.max(1, Number(result[1])) };
  },
};

export class DashboardAuthRateLimiter {
  constructor(private readonly store: DashboardAuthRateLimitStore = redisStore) {}

  async consume(identifier: string) {
    const digest = createHash('sha256').update(identifier).digest('hex');
    try {
      const result = await this.store.increment(`dashboard-auth:${digest}`, env.DASHBOARD_AUTH_RATE_LIMIT_WINDOW_SECONDS);
      if (result.count > env.DASHBOARD_AUTH_RATE_LIMIT_REQUESTS) {
        throw new AppError(429, 'DASHBOARD_AUTH_RATE_LIMITED', 'Too many authentication attempts. Try again later.', { retryAfter: result.ttl });
      }
      return result;
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError(503, 'REDIS_UNAVAILABLE', 'Authentication protection is temporarily unavailable');
    }
  }
}

export const dashboardAuthRateLimiter = new DashboardAuthRateLimiter();
