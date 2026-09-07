import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    setupFiles: ['./tests/setup.ts'],
    clearMocks: true,
    include: ['tests/**/*.test.{ts,tsx}', 'packages/node/test/**/*.test.ts'],
  },
});
