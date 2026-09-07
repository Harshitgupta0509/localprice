import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../dashboard/src/auth', () => ({
  useAuth: () => ({ user: { email: 'signed-in@example.com' }, loading: false, isPlatformAdmin: false, refresh: vi.fn() }),
}));

import { App } from '../dashboard/src/App';

describe('signup with an existing session', () => {
  it.each(['/signup', '/sign-up'])('keeps the registration form accessible at %s', (path) => {
    const html = renderToString(createElement(MemoryRouter, { initialEntries: [path] }, createElement(App)));
    expect(html).toContain('Create workspace');
    expect(html).toContain('name="email"');
    expect(html).toContain('autoComplete="new-password"');
  });
});
