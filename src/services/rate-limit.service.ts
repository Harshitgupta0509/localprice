import { env } from '../config/env.js';
import { ensureRedisConnected } from '../lib/redis.js';
import type { AuthContext } from '../types/auth-context.js';
import { AppError } from '../utils/app-error.js';

export type RateLimitResult = {
  limit: number;
  remaining: number;
  resetAt: number;
  retryAfter: number;
  exceeded: boolean;
};

export type RateLimitStore = {
  increment(key: string, windowSeconds: number): Promise<{ count: number; ttl: number }>;
};

const incrementScript = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
local ttl = redis.call('TTL', KEYS[1])
return {count, ttl}
`;

const redisRateLimitStore: RateLimitStore = {
  async increment(key, windowSeconds) {
    const client = await ensureRedisConnected();
    const result = await client.eval(incrementScript, {
      keys: [key],
      arguments: [windowSeconds.toString()],
    }) as [number, number];
    return { count: Number(result[0]), ttl: Math.max(1, Number(result[1])) };
  },
};

export const rateLimitRedisKey = (auth: AuthContext): string =>
  `rl:${auth.projectId}:${auth.apiMode}`;

export class ProjectRateLimiter {
  constructor(private readonly store: RateLimitStore = redisRateLimitStore) {}

  async consume(auth: AuthContext, now: Date = new Date()): Promise<RateLimitResult> {
    let state: { count: number; ttl: number };
    try {
      state = await this.store.increment(rateLimitRedisKey(auth), env.RATE_LIMIT_WINDOW_SECONDS);
    } catch {
      throw new AppError(503, 'REDIS_UNAVAILABLE', 'Request protection is temporarily unavailable');
    }

    const remaining = Math.max(0, env.RATE_LIMIT_REQUESTS - state.count);
    return {
      limit: env.RATE_LIMIT_REQUESTS,
      remaining,
      resetAt: Math.ceil(now.getTime() / 1000) + state.ttl,
      retryAfter: state.ttl,
      exceeded: state.count > env.RATE_LIMIT_REQUESTS,
    };
  }
}

export const projectRateLimiter = new ProjectRateLimiter();
