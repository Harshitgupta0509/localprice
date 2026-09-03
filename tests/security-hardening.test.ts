import { describe, expect, it, vi } from 'vitest';
import { DashboardAuthRateLimiter, type DashboardAuthRateLimitStore } from '../src/services/dashboard-auth-rate-limit.service.js';

describe('dashboard authentication hardening', () => {
  it('uses a hashed Redis identifier rather than storing raw email or IP', async () => {
    const store: DashboardAuthRateLimitStore = { increment: vi.fn(async () => ({ count: 1, ttl: 300 })) };
    await new DashboardAuthRateLimiter(store).consume('203.0.113.10:owner@example.com');
    const key = vi.mocked(store.increment).mock.calls[0]?.[0];
    expect(key).toMatch(/^dashboard-auth:[a-f0-9]{64}$/);
    expect(key).not.toContain('owner@example.com'); expect(key).not.toContain('203.0.113.10');
  });

  it('blocks attempts above the configured limit with a controlled retry value', async () => {
    const store: DashboardAuthRateLimitStore = { increment: vi.fn(async () => ({ count: 11, ttl: 145 })) };
    await expect(new DashboardAuthRateLimiter(store).consume('client')).rejects.toMatchObject({ statusCode: 429, code: 'DASHBOARD_AUTH_RATE_LIMITED', details: { retryAfter: 145 } });
  });

  it('fails closed when Redis cannot enforce authentication protection', async () => {
    const store: DashboardAuthRateLimitStore = { increment: vi.fn(async () => { throw new Error('redis endpoint secret'); }) };
    await expect(new DashboardAuthRateLimiter(store).consume('client')).rejects.toMatchObject({ statusCode: 503, code: 'REDIS_UNAVAILABLE', message: 'Authentication protection is temporarily unavailable' });
  });
});
