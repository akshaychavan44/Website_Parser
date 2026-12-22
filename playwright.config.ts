import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  fullyParallel: true,
  workers: 3, // More browsers at once slow each other down and take longer overall.
  reporter: 'list',
});
