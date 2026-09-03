import { describe, it, expect } from 'vitest';
import { assertApproved, calendarMonthPeriod } from '../src/services/early-access.service.js';
import { summarizeActivity, summarizeLatency } from '../src/services/analytics.service.js';
import { feedbackSchema } from '../src/services/feedback.service.js';
import { classifyOutcome } from '../src/middleware/request-metrics.js';
import { fingerprintRequest } from '../src/utils/request-fingerprint.js';

describe('Early Access rules and analytics', () => {
  it('weights endpoint latency by request count, not by aggregate rows', () => {
    expect(summarizeLatency([
      { operation: 'QUOTE_CREATE', count: 2, latencyMsSum: 200 },
      { operation: 'QUOTE_CREATE', count: 1, latencyMsSum: 400 },
      { operation: 'QUOTE_VERIFY', count: 4, latencyMsSum: 200 },
    ])).toEqual({ QUOTE_CREATE: { requests: 3, averageLatencyMs: 200 }, QUOTE_VERIFY: { requests: 4, averageLatencyMs: 50 } });
    expect(summarizeLatency([])).toEqual({});
  });
  it.each(['PENDING', 'DISABLED', 'REVOKED', undefined])('fails closed for %s access', status => {
    expect(() => assertApproved(status)).toThrow(expect.objectContaining({ code: 'EARLY_ACCESS_REQUIRED' }));
  });
  it('accepts approved access only', () => expect(() => assertApproved('APPROVED')).not.toThrow());
  it('resets at UTC month boundary including year rollover', () => {
    expect(calendarMonthPeriod(new Date('2026-12-31T23:59:59Z'))).toEqual({ periodStart: new Date('2026-12-01Z'), periodEnd: new Date('2027-01-01Z') });
    expect(calendarMonthPeriod(new Date('2027-01-01T00:00:00Z')).periodStart).toEqual(new Date('2027-01-01Z'));
  });
  it('normalizes object order but preserves mode in durable identity', () => {
    expect(fingerprintRequest({ amount: 49, pricingMode: 'fx' })).toBe(fingerprintRequest({ pricingMode: 'fx', amount: 49 }));
    expect(fingerprintRequest({ amount: 49, pricingMode: 'fx' })).not.toBe(fingerprintRequest({ amount: 49, pricingMode: 'localized' }));
  });
  it('computes nonoverlapping repeat buckets, mode, currency, cohort and integration depth', () => {
    const row = { organizationId: 'org', projectId: 'p1', day: new Date('2026-09-01Z'), operation: 'QUOTE_CREATE', pricingMode: 'LOCALIZED', sourceCurrency: 'USD', productType: 'saas', count: 1 };
    const summary = summarizeActivity([row, { ...row, projectId: 'p2', count: 10 }, { ...row, projectId: 'p3', count: 11, pricingMode: 'FX', productType: null }, { ...row, projectId: 'p4', operation: 'QUOTE_VERIFY', day: new Date('2026-08-01Z'), count: 2 }], new Date('2026-09-02Z'));
    expect(summary.repeatProjects).toEqual({ one: 1, twoToTen: 2, overTen: 1 });
    expect(summary.pricingModes).toEqual({ LOCALIZED: 13, FX: 11 });
    expect(summary.categories.saas).toBe(13); expect(summary.currencies.USD).toBe(24);
    expect(summary.returningOrganizations7d).toBe(1); expect(summary.returningOrganizations30d).toBe(1);
    expect(summary.funnel).toEqual({ firstQuote: 3, multipleQuotes: 2, verified: 1, repeatedVerification: 1 });
  });
  it.each([[400, undefined, 'VALIDATION_FAILURE'], [401, undefined, 'AUTH_FAILURE'], [429, 'QUOTA_EXCEEDED', 'QUOTA_EXCEEDED'], [429, 'RATE_LIMIT_EXCEEDED', 'RATE_LIMIT'], [503, 'FX_PROVIDER_UNAVAILABLE', 'FX_FAILURE'], [410, 'QUOTE_EXPIRED', 'QUOTE_EXPIRED'], [500, undefined, 'SERVER_ERROR']] as const)('classifies %s / %s', (status, code, expected) => expect(classifyOutcome(status, code)).toBe(expected));
  it('records replays as HTTP success but not new business operations', () => expect(classifyOutcome(201, undefined, true)).toBe('REPLAY'));
  it('validates feedback and rejects unknown fields or excessive data', () => {
    expect(feedbackSchema.safeParse({ rating: 'USEFUL', comment: 'Helpful' }).success).toBe(true);
    expect(feedbackSchema.safeParse({ rating: 'USEFUL', accessStatus: 'APPROVED' }).success).toBe(false);
    expect(feedbackSchema.safeParse({ rating: 'USEFUL', comment: 'x'.repeat(2001) }).success).toBe(false);
  });
});
