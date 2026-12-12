import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    globalSetup: './src/test/globalSetup.ts',
    fileParallelism: false,
    hookTimeout: 120_000,
    testTimeout: 30_000,
    teardownTimeout: 120_000,
  },
})
