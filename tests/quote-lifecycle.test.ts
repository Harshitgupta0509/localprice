import { describe, expect, it } from 'vitest';
import {
  calculateQuoteExpiry,
  generatePublicQuoteId,
  resolveEffectiveQuoteStatus,
} from '../src/domain/quotes/quote-lifecycle.js';

describe('quote lifecycle', () => {
  it('generates secure-looking non-sequential public quote IDs', () => {
    const ids = new Set(Array.from({ length: 100 }, () => generatePublicQuoteId()));
    expect(ids.size).toBe(100);
    for (const id of ids) expect(id).toMatch(/^quote_[A-Za-z0-9_-]{24}$/);
  });

  it('calculates quote expiry from the configured TTL duration', () => {
    const createdAt = new Date('2026-08-30T12:00:00.000Z');
    expect(calculateQuoteExpiry(createdAt, 30).toISOString()).toBe('2026-08-30T12:30:00.000Z');
  });

  it('keeps a quote active before expiration', () => {
    expect(resolveEffectiveQuoteStatus({
      status: 'ACTIVE',
      expiresAt: new Date('2026-08-30T12:30:00.000Z'),
    }, new Date('2026-08-30T12:29:59.999Z'))).toBe('ACTIVE');
  });

  it('expires a quote at the exact expiresAt instant', () => {
    const expiresAt = new Date('2026-08-30T12:30:00.000Z');
    expect(resolveEffectiveQuoteStatus({ status: 'ACTIVE', expiresAt }, expiresAt)).toBe('EXPIRED');
  });

  it('expires a quote immediately after expiresAt', () => {
    expect(resolveEffectiveQuoteStatus({
      status: 'ACTIVE',
      expiresAt: new Date('2026-08-30T12:30:00.000Z'),
    }, new Date('2026-08-30T12:30:00.001Z'))).toBe('EXPIRED');
  });

  it('preserves invalidation as the effective status', () => {
    expect(resolveEffectiveQuoteStatus({
      status: 'INVALIDATED',
      expiresAt: new Date('2026-08-30T12:30:00.000Z'),
    }, new Date('2026-08-30T13:00:00.000Z'))).toBe('INVALIDATED');
  });
});
