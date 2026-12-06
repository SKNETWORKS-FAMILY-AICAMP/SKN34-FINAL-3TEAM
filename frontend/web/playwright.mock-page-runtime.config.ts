import { defineConfig, devices } from '@playwright/test'
import { parentTourSeenState } from './tests/support/parentTour.ts'

export default defineConfig({
  testDir: './tests/mock-page-runtime',
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  timeout: 30_000,
  reporter: 'list',
  outputDir: 'test-results/mock-page-runtime',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: 'http://127.0.0.1:5284',
    storageState: parentTourSeenState('http://127.0.0.1:5284'),
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: { executablePath: process.env.CHROME_PATH || undefined },
  },
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 5284 --strictPort',
    url: 'http://127.0.0.1:5284/login',
    reuseExistingServer: false,
    env: { VITE_API_MOCK: 'true', VITE_SHARED_DEVICE_MOCK: 'false', VITE_PAGE_MOCK: 'true' },
    timeout: 60_000,
  },
})
