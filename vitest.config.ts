import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  test: {
    globals: false,
    environment: 'node',
    setupFiles: ['./tests/setup.ts'],
    testTimeout: 30_000,
    hookTimeout: 60_000,
    pool: 'forks',
    poolOptions: { forks: { singleFork: false } },
    coverage: { provider: 'v8', reporter: ['text', 'html'], include: ['src/**'] },
  },
  resolve: {
    alias: { '@': path.resolve(__dirname, './src') },
  },
});
