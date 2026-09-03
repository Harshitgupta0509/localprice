import { fileURLToPath, URL } from 'node:url';
import { cpSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [
    react(),
    {
      name: 'localprice-landing-output',
      closeBundle() {
        cpSync(
          fileURLToPath(new URL('../website', import.meta.url)),
          fileURLToPath(new URL('../dist-dashboard/website', import.meta.url)),
          { recursive: true },
        );
      },
    },
  ],
  server: { port: 5173, proxy: { '/v1': 'http://localhost:3000', '/docs': 'http://localhost:3000' } },
  build: {
    outDir: '../dist-dashboard',
    emptyOutDir: true,
  },
});
