import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@core': at('../core/src') }, dedupe: ['viem'] },
  server: { port: 5174, host: '127.0.0.1', proxy: { '/api': `http://127.0.0.1:${process.env.SITE_PORT ?? 8788}` }, fs: { allow: [at('.'), at('../core')] } },
  preview: { proxy: {} },
  build: { target: 'es2022' },
});
