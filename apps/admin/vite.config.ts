import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';

// Served by the Worker under /admin/ (assets are merged by scripts/assemble-site.mjs).
export default defineConfig({
  base: '/admin/',
  plugins: [react(), tailwind()],
  server: { port: 5174, proxy: { '/api': 'http://127.0.0.1:8787' } },
});
