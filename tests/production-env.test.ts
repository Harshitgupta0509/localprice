import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const original = { ...process.env };
const productionValues = () => Object.assign(process.env, {
  NODE_ENV: 'production',
  DASHBOARD_ORIGIN: 'https://app.localprice.test',
  BILLING_RETURN_URL: 'https://app.localprice.test/billing',
  REDIS_URL: 'rediss://default:placeholder@redis.localprice.test:6379',
  BILLING_PROVIDER_SECRET_KEY: 'sk_live_placeholder',
  BILLING_WEBHOOK_SECRET: 'whsec_placeholder',
  BILLING_PRICE_STARTER: 'price_starter',
  BILLING_PRICE_GROWTH: 'price_growth',
  BILLING_PRICE_BUSINESS: 'price_business',
});

beforeEach(() => { vi.resetModules(); productionValues(); });
afterAll(() => { process.env = original; });

describe('production environment policy', () => {
  it('starts with HTTPS and TLS Redis without billing credentials', async () => {
    for (const key of Object.keys(process.env)) if (key.startsWith('BILLING_')) delete process.env[key];
    delete process.env.FX_API_KEY;
    await expect(import('../src/config/env.js')).resolves.toHaveProperty('env.NODE_ENV', 'production');
  });

  it('rejects insecure active service URLs', async () => {
    process.env.BILLING_PROVIDER_SECRET_KEY = 'sk_test_placeholder';
    process.env.REDIS_URL = 'redis://default:placeholder@redis.test:6379';
    process.env.DASHBOARD_ORIGIN = 'http://app.localprice.test';
    await expect(import('../src/config/env.js')).rejects.toThrow(/must use HTTPS|must use TLS/);
  });
});
