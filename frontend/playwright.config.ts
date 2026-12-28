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
    baseURL: 'http://127.0.0.1:17873',
    viewport: { width: 1440, height: 940 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'python ../scripts/browser_server.py',
    url: 'http://127.0.0.1:17873/api/health',
    reuseExistingServer: false,
    timeout: 30000,
  },
})
