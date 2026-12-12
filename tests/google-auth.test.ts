import { beforeEach, describe, expect, it, vi } from 'vitest';

const { users } = vi.hoisted(() => {
  process.env.GOOGLE_CLIENT_ID = 'client-123.apps.googleusercontent.com';
  process.env.GOOGLE_CLIENT_SECRET = 'test-secret';
  return { users: [] as Record<string, any>[] };
});

vi.mock('../src/lib/prisma.js', () => {
  const findUnique = vi.fn(async ({ where }: { where: Record<string, string> }) =>
    users.find((user) => Object.entries(where).every(([key, value]) => user[key] === value)) ?? null);
  const tx = {
    user: { create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => { const user = { id: `user-${users.length + 1}`, ...data }; users.push(user); return user; }) },
    organization: { create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: 'org-1', ...data })) },
    organizationMembership: { create: vi.fn(async ({ data }: { data: unknown }) => data) },
  };
  return {
    prisma: {
      user: {
        findUnique,
        update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          const user = users.find((entry) => entry.id === where.id)!; Object.assign(user, data); return user;
        }),
      },
      dashboardSession: { create: vi.fn(async ({ data }: { data: unknown }) => data) },
      $transaction: vi.fn(async (run: (client: typeof tx) => unknown) => run(tx)),
      tx,
    },
  };
});

const google = await import('../src/services/google-auth.service.js');
const { prisma } = await import('../src/lib/prisma.js') as unknown as { prisma: { tx: { organization: { create: ReturnType<typeof vi.fn> } } } };

const idToken = (claims: Record<string, unknown>) => `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig`;
const saved = (intent: 'login' | 'signup', workspace?: string) => ({ state: 'state-abc', nonce: 'nonce-xyz', verifier: 'verifier', intent, ...(workspace ? { workspace } : {}) });
const good = { iss: 'https://accounts.google.com', aud: 'client-123.apps.googleusercontent.com', exp: Math.floor(Date.now() / 1000) + 600,
  nonce: 'nonce-xyz', sub: 'google-sub-1', email: 'Founder@Example.com', email_verified: true, name: 'Asha Founder' };

beforeEach(() => { users.length = 0; });

describe('Google sign-in', () => {
  it('builds a PKCE authorization URL for our callback', () => {
    const { url, cookieValue } = google.startGoogleLogin('signup', 'Acme');
    const parsed = new URL(url);
    expect(parsed.origin + parsed.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(parsed.searchParams.get('redirect_uri')).toBe('http://localhost:5173/v1/dashboard/auth/google/callback');
    expect(parsed.searchParams.get('code_challenge_method')).toBe('S256');
    const state = google.decodeState(cookieValue)!;
    expect(parsed.searchParams.get('state')).toBe(state.state);
    expect(state).toMatchObject({ intent: 'signup', workspace: 'Acme' });
  });

  it('accepts a valid Google ID token and sends the PKCE verifier', async () => {
    const exchange = vi.fn(async () => ({ id_token: idToken(good) }));
    const profile = await google.finishGoogleLogin({ code: 'code-1', state: 'state-abc' }, saved('login'), exchange);
    expect(profile).toEqual({ sub: 'google-sub-1', email: 'founder@example.com', name: 'Asha Founder' });
    const body = (exchange.mock.calls[0] as unknown as [URLSearchParams])[0];
    expect(body.get('code_verifier')).toBe('verifier');
  });

  it.each([
    ['a wrong state', { code: 'c', state: 'other' }, good, 'GOOGLE_LOGIN_EXPIRED'],
    ['another app audience', { code: 'c', state: 'state-abc' }, { ...good, aud: 'evil' }, 'GOOGLE_LOGIN_FAILED'],
    ['a replayed nonce', { code: 'c', state: 'state-abc' }, { ...good, nonce: 'old' }, 'GOOGLE_LOGIN_FAILED'],
    ['an expired token', { code: 'c', state: 'state-abc' }, { ...good, exp: 1 }, 'GOOGLE_LOGIN_FAILED'],
    ['an unverified email', { code: 'c', state: 'state-abc' }, { ...good, email_verified: false }, 'GOOGLE_EMAIL_UNVERIFIED'],
    ['a cancelled consent', { error: 'access_denied', state: 'state-abc' }, good, 'GOOGLE_LOGIN_CANCELLED'],
  ])('rejects %s', async (_label, query, claims, code) => {
    await expect(google.finishGoogleLogin(query, saved('login'), async () => ({ id_token: idToken(claims) }))).rejects.toMatchObject({ code });
  });

  it('links an existing email account the first time', async () => {
    users.push({ id: 'user-1', email: 'founder@example.com', name: 'Asha', passwordHash: 'h', passwordSalt: 's', googleSub: null });
    const result = await google.signInWithGoogle({ sub: 'google-sub-1', email: 'founder@example.com', name: 'Asha' }, saved('login'));
    expect(result.created).toBe(false);
    expect(users[0]!.googleSub).toBe('google-sub-1');
  });

  it('never creates an account from the sign-in page', async () => {
    await expect(google.signInWithGoogle({ sub: 's', email: 'new@example.com', name: 'New' }, saved('login')))
      .rejects.toMatchObject({ code: 'GOOGLE_NO_ACCOUNT' });
  });

  it('creates a pending workspace on sign-up, with no password', async () => {
    const result = await google.signInWithGoogle({ sub: 'google-sub-2', email: 'new@example.com', name: 'New Seller' }, saved('signup', 'Acme AI'));
    expect(result.created).toBe(true);
    expect(users[0]).toMatchObject({ email: 'new@example.com', googleSub: 'google-sub-2' });
    expect(users[0]!.passwordHash).toBeUndefined();
    expect(prisma.tx.organization.create).toHaveBeenCalledWith({ data: expect.objectContaining({ name: 'Acme AI', accessStatus: 'PENDING' }) });
  });

  it('refuses an email already tied to another Google account', async () => {
    users.push({ id: 'user-1', email: 'founder@example.com', name: 'Asha', googleSub: 'someone-else' });
    await expect(google.signInWithGoogle({ sub: 'google-sub-1', email: 'founder@example.com', name: 'Asha' }, saved('login')))
      .rejects.toMatchObject({ code: 'GOOGLE_ACCOUNT_MISMATCH' });
  });
});
