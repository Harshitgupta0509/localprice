import { fileURLToPath, URL } from 'node:url';
import { cpSync, mkdirSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [
    react(),
    {
      name: 'localprice-landing-output',
      closeBundle() {
        const outputDirectory = fileURLToPath(new URL('../dist-dashboard', import.meta.url));

        // Vercel gives a physical /index.html precedence over a root rewrite.
        // Keep the SPA document under /dashboard and make the marketing site the
        // actual root document, so each part of LocalPrice has a stable URL.
        mkdirSync(`${outputDirectory}/dashboard`, { recursive: true });
        cpSync(`${outputDirectory}/index.html`, `${outputDirectory}/dashboard/index.html`);
        cpSync(
          fileURLToPath(new URL('../website', import.meta.url)),
          `${outputDirectory}/website`,
          { recursive: true },
        );
        cpSync(
          fileURLToPath(new URL('../website/docs', import.meta.url)),
          `${outputDirectory}/docs`,
          { recursive: true },
        );
        cpSync(`${outputDirectory}/website/index.html`, `${outputDirectory}/index.html`);
      },
    },
  ],
  server: { port: 5173, proxy: { '/v1': 'http://localhost:3000', '/docs': 'http://localhost:3000' } },
  build: {
    outDir: '../dist-dashboard',
    emptyOutDir: true,
  },
});
