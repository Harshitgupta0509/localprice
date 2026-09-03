import { Writable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { createLogger } from '../src/lib/logger.js';
import { gracefulShutdown } from '../src/server-lifecycle.js';
import { checkReadiness } from '../src/services/readiness.service.js';

describe('production reliability', () => {
  it('reports ready only when PostgreSQL and Redis are healthy', async () => {
    await expect(checkReadiness({
      checkDatabase: vi.fn().mockResolvedValue(1),
      checkRedis: vi.fn().mockResolvedValue('PONG'),
    })).resolves.toBe(true);
  });

  it('reports not ready when PostgreSQL is unavailable', async () => {
    await expect(checkReadiness({
      checkDatabase: vi.fn().mockRejectedValue(new Error('database down')),
      checkRedis: vi.fn().mockResolvedValue('PONG'),
    })).resolves.toBe(false);
  });

  it('reports not ready when Redis is unavailable', async () => {
    await expect(checkReadiness({
      checkDatabase: vi.fn().mockResolvedValue(1),
      checkRedis: vi.fn().mockRejectedValue(new Error('redis down')),
    })).resolves.toBe(false);
  });

  it('closes HTTP before disconnecting Prisma and Redis', async () => {
    const events: string[] = [];
    const server = {
      close: (callback: (error?: Error) => void) => {
        events.push('http');
        callback();
      },
    };
    const disconnectDatabase = vi.fn(async () => { events.push('database'); });
    const disconnectRedis = vi.fn(async () => { events.push('redis'); });

    await gracefulShutdown(server, { disconnectDatabase, disconnectRedis });

    expect(events[0]).toBe('http');
    expect(new Set(events.slice(1))).toEqual(new Set(['database', 'redis']));
    expect(disconnectDatabase).toHaveBeenCalledOnce();
    expect(disconnectRedis).toHaveBeenCalledOnce();
  });

  it('redacts authorization headers, API keys, and infrastructure secrets', () => {
    let output = '';
    const destination = new Writable({
      write(chunk, _encoding, callback) {
        output += chunk.toString();
        callback();
      },
    });
    const testLogger = createLogger(destination);
    const apiKey = 'lp_live_sensitive_api_key_value';
    const redisUrl = 'rediss://default:secret-password@example.invalid:6379';
    const sessionCookie = 'localprice_session=session-secret-value';

    testLogger.info({
      req: { headers: { authorization: `Bearer ${apiKey}`, cookie: sessionCookie } },
      res: { headers: { 'set-cookie': sessionCookie } },
      apiKey,
      REDIS_URL: redisUrl,
      safe: 'visible',
    }, 'redaction check');

    expect(output).toContain('[REDACTED]');
    expect(output).toContain('visible');
    expect(output).not.toContain(apiKey);
    expect(output).not.toContain(redisUrl);
    expect(output).not.toContain('secret-password');
    expect(output).not.toContain('session-secret-value');
  });
});
