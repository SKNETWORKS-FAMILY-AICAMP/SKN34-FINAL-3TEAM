import { defineConfig, devices } from '@playwright/test'

/** Exercise the real production bundle; only HTTP API responses are stubbed by Playwright. */
export default defineConfig({
  testDir: './tests/parent-tour-prod',
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  timeout: 30_000,
  reporter: 'list',
  outputDir: 'test-results/parent-tour-prod',
  use: {
    baseURL: 'http://127.0.0.1:5289',
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: { executablePath: process.env.CHROME_PATH || undefined },
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    { name: 'mobile', use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 } } },
  ],
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 5289 --strictPort',
    url: 'http://127.0.0.1:5289/login',
    reuseExistingServer: false,
    timeout: 30_000,
  },
})
