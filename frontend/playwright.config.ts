import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: false,
  workers: 1,
  timeout: 90000,
  expect: { timeout: 6000 },
  reporter: [['list'], ['junit', { outputFile: 'test-results/browser.xml' }]],
  use: {
    actionTimeout: 8000,
    viewport: { width: 1440, height: 940 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
})
