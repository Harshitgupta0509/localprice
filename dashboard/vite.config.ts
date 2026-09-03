import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [react()],
  server: { port: 5173, proxy: { '/v1': 'http://localhost:3000', '/docs': 'http://localhost:3000' } },
  build: { outDir: '../dist-dashboard', emptyOutDir: true },
});
