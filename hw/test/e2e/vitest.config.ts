import path from 'node:path';
import { defineConfig } from 'vitest/config';

const E2E_ROOT = __dirname;
const WEB_ROOT = path.resolve(E2E_ROOT, '../../app/web');

export default defineConfig({
  root: E2E_ROOT,
  resolve: {
    alias: {
      '@': WEB_ROOT,
    },
  },
  test: {
    include: ['unit/**/*.test.ts'],
    environment: 'node',
  },
});
