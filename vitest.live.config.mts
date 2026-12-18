import { defineConfig } from 'vitest/config';

// Live checks call a real site; run them on purpose only (see tests/live.check.ts).
export default defineConfig({ test: { include: ['tests/**/*.check.ts'] } });
