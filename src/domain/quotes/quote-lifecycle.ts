import { randomBytes } from 'node:crypto';

export type QuoteLifecycleStatus = 'ACTIVE' | 'EXPIRED' | 'INVALIDATED';

export type QuoteLifecycleState = {
  status: QuoteLifecycleStatus;
  expiresAt: Date;
};

export const generatePublicQuoteId = (): string =>
  `quote_${randomBytes(18).toString('base64url')}`;

export const calculateQuoteExpiry = (createdAt: Date, ttlMinutes: number): Date =>
  new Date(createdAt.getTime() + ttlMinutes * 60_000);

export const resolveEffectiveQuoteStatus = (
  quote: QuoteLifecycleState,
  now: Date = new Date(),
): QuoteLifecycleStatus => {
  if (quote.status === 'INVALIDATED') return 'INVALIDATED';
  if (now.getTime() >= quote.expiresAt.getTime()) return 'EXPIRED';
  return quote.status;
};
