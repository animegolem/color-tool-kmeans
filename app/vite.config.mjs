import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';

export default defineConfig({
  base: './', // the same build is a website and the desktop app's files
  plugins: [svelte()],
  worker: { format: 'es' },
  server: { port: 8760, strictPort: true, fs: { allow: ['..'] } },
  preview: { port: 8761, strictPort: true },
  build: { target: 'es2022', outDir: 'dist', emptyOutDir: true },
});
