import { describe, expect, it } from 'vitest';
import { ProjectRateLimiter, rateLimitRedisKey } from '../src/services/rate-limit.service.js';
import type { RateLimitStore } from '../src/services/rate-limit.service.js';
import type { AuthContext } from '../src/types/auth-context.js';

class MemoryRateLimitStore implements RateLimitStore {
  readonly counts = new Map<string, number>();
  unavailable = false;

  async increment(key: string, windowSeconds: number) {
    if (this.unavailable) throw new Error('redis unavailable');
    const count = (this.counts.get(key) ?? 0) + 1;
    this.counts.set(key, count);
    return { count, ttl: windowSeconds };
  }
}

const context = (projectId: string, apiMode: 'TEST' | 'LIVE' = 'TEST'): AuthContext => ({
  organizationId: '10000000-0000-4000-8000-000000000001',
  projectId,
  apiKeyId: '30000000-0000-4000-8000-000000000001',
  apiMode,
});

describe('project rate limiter', () => {
  it('uses separate project and TEST/LIVE buckets', () => {
    expect(rateLimitRedisKey(context('project-a'))).toBe('rl:project-a:TEST');
    expect(rateLimitRedisKey(context('project-a', 'LIVE'))).toBe('rl:project-a:LIVE');
    expect(rateLimitRedisKey(context('project-b'))).toBe('rl:project-b:TEST');
  });

  it('allows requests under the limit and returns limit metadata', async () => {
    const result = await new ProjectRateLimiter(new MemoryRateLimitStore()).consume(context('project-a'));
    expect(result.exceeded).toBe(false);
    expect(result.remaining).toBe(99);
    expect(result.limit).toBe(100);
  });

  it('marks a request above the configured limit as exceeded', async () => {
    const store = new MemoryRateLimitStore();
    store.counts.set('rl:project-a:TEST', 100);
    const result = await new ProjectRateLimiter(store).consume(context('project-a'));
    expect(result.exceeded).toBe(true);
    expect(result.remaining).toBe(0);
  });

  it('does not share counters between projects or modes', async () => {
    const store = new MemoryRateLimitStore();
    const limiter = new ProjectRateLimiter(store);
    await limiter.consume(context('project-a'));
    await limiter.consume(context('project-a', 'LIVE'));
    await limiter.consume(context('project-b'));
    expect([...store.counts.values()]).toEqual([1, 1, 1]);
  });

  it('fails closed with a controlled error during Redis outage', async () => {
    const store = new MemoryRateLimitStore();
    store.unavailable = true;
    await expect(new ProjectRateLimiter(store).consume(context('project-a'))).rejects.toMatchObject({
      statusCode: 503,
      code: 'REDIS_UNAVAILABLE',
    });
  });
});
