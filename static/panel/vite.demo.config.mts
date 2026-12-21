import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

// Public web demo of the panel (no Jira, nothing posted): npm run build:demo, served by the home page at /demo/panel/.
export default defineConfig({
  plugins: [react()],
  base: './',
  root: fileURLToPath(new URL('./demo', import.meta.url)),
  resolve: {
    alias: { '@forge/bridge': fileURLToPath(new URL('./demo/bridge.ts', import.meta.url)) },
  },
  build: {
    outDir: fileURLToPath(new URL('./build-demo', import.meta.url)),
    emptyOutDir: true,
  },
});
