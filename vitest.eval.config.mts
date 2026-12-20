import { defineConfig } from 'vitest/config';

// The dataset eval calls the public Apache Jira (cached in eval/.cache). Run it on purpose only: npm run eval.
export default defineConfig({ test: { include: ['eval/**/*.eval.ts'], testTimeout: 60 * 60 * 1000 } });
