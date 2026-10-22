import { describe, it, expect, vi } from 'vitest';
import { crossedThresholds, describeQuotaNotice, quotaWarningThreshold, sendQuotaNotices, type QuotaNotice } from '../src/services/quota-notice.service.js';
import { sendEmail } from '../src/lib/mailer.js';
import { defaultQuota } from '../src/services/early-access.service.js';

const none = { warning: false, exhausted: false };
const resetsAt = new Date('2026-11-01T00:00:00Z');
const notice = (level: QuotaNotice['level'], overrides: Partial<QuotaNotice> = {}): QuotaNotice =>
  ({ level, scope: 'organization', limit: 1000, used: level === 'EXHAUSTED' ? 1000 : 800, resetsAt, ...overrides });

const fakeDb = (organization: unknown) => ({ organization: { findUnique: vi.fn().mockResolvedValue(organization) } }) as never;
const organization = {
  name: 'Acme',
  memberships: [{ user: { email: 'founder@acme.test' } }, { user: { email: 'cto@acme.test' } }],
  projects: [{ id: 'project-1', name: 'Checkout' }],
};

describe('quota notice thresholds', () => {
  it('defaults new organizations to the free 1,000 operation quota', () => expect(defaultQuota()).toBe(1000));

  it('warns at 80% and exhausts at 100%, rounding the warning up', () => {
    expect(quotaWarningThreshold(1000)).toBe(800);
    expect(quotaWarningThreshold(7)).toBe(6);
    expect(crossedThresholds(799, 1000, none)).toEqual({ warning: false, exhausted: false });
    expect(crossedThresholds(800, 1000, none)).toEqual({ warning: true, exhausted: false });
    expect(crossedThresholds(1000, 1000, none)).toEqual({ warning: true, exhausted: true });
  });

  it('never claims a notice twice in the same period', () => {
    expect(crossedThresholds(900, 1000, { warning: true, exhausted: false })).toEqual({ warning: false, exhausted: false });
    expect(crossedThresholds(1000, 1000, { warning: true, exhausted: true })).toEqual({ warning: false, exhausted: false });
  });

  it('never notifies a zero quota, which rejects before counting', () => expect(crossedThresholds(1, 0, none)).toEqual(none));
});

describe('quota notice content', () => {
  it('describes warnings with usage, reset time and the dashboard link', () => {
    const { subject, text } = describeQuotaNotice(notice('WARNING'), 'Acme');
    expect(subject).toBe('LocalPrice: Acme has used 80% of its free monthly quota');
    expect(text).toContain('800 of 1,000');
    expect(text).toContain('2026-11-01 00:00 UTC');
    expect(text).toContain('http://localhost:5173/app/usage');
  });

  it('names the project for project-scoped exhaustion', () => {
    const { subject, text } = describeQuotaNotice(notice('EXHAUSTED', { scope: 'project', projectId: 'project-1' }), 'Acme', 'Checkout');
    expect(subject).toBe('LocalPrice: project "Checkout" in Acme has reached its free monthly quota');
    expect(text).toContain('now return HTTP 429 QUOTA_EXCEEDED');
  });
});

describe('quota notice delivery', () => {
  it('emails owners and admins, and also the platform owner on exhaustion', async () => {
    const deliver = vi.fn().mockResolvedValue(true);
    const db = fakeDb(organization);
    await sendQuotaNotices('org-1', [notice('WARNING'), notice('EXHAUSTED', { scope: 'project', projectId: 'project-1' })], deliver, db);
    expect((db as any).organization.findUnique.mock.calls[0][0].select.memberships.where).toEqual({ role: { in: ['OWNER', 'ADMIN'] } });
    expect(deliver).toHaveBeenCalledTimes(3);
    const [customerWarning, customerExhausted, ownerExhausted] = deliver.mock.calls.map(([email]) => email);
    expect(customerWarning).toMatchObject({ to: ['founder@acme.test', 'cto@acme.test'], replyTo: 'owner@example.com' });
    expect(customerExhausted.subject).toContain('project "Checkout"');
    expect(ownerExhausted).toMatchObject({ to: ['owner@example.com'], subject: expect.stringMatching(/^\[Owner\] /) });
    expect(ownerExhausted.text).toContain('Organization ID: org-1');
  });

  it('does nothing without notices', async () => {
    const deliver = vi.fn(); const db = fakeDb(organization);
    await sendQuotaNotices('org-1', [], deliver, db);
    expect(deliver).not.toHaveBeenCalled(); expect((db as any).organization.findUnique).not.toHaveBeenCalled();
  });

  it('never throws when delivery fails, so the API request still succeeds', async () => {
    const deliver = vi.fn().mockRejectedValue(new Error('provider down'));
    await expect(sendQuotaNotices('org-1', [notice('WARNING')], deliver, fakeDb(organization))).resolves.toBeUndefined();
  });

  it('logs instead of sending when no email provider is configured', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    await expect(sendEmail({ to: ['a@b.test'], subject: 'x', text: 'y' })).resolves.toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});
