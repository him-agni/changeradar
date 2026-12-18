import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

// Local preview of the panel with a stand-in Forge bridge and the demo fixture: npm run preview.
export default defineConfig({
  plugins: [react()],
  root: fileURLToPath(new URL('./preview', import.meta.url)),
  resolve: {
    alias: { '@forge/bridge': fileURLToPath(new URL('./preview/bridge.ts', import.meta.url)) },
  },
  server: {
    port: 5180,
    strictPort: true,
    fs: { allow: [fileURLToPath(new URL('../..', import.meta.url))] },
  },
});
