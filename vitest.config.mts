import { defineConfig } from 'vitest/config';

// The maintained tests only: not the live-site check (vitest.live.config.mts) or local scratch folders.
export default defineConfig({ test: { include: ['tests/**/*.test.ts'] } });
