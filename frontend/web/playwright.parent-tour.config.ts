import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './tests/browser',
  testMatch: 'parentSpotlightTour.spec.ts',
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  timeout: 30_000,
  reporter: 'list',
  outputDir: 'test-results/parent-tour',
  use: {
    baseURL: 'http://127.0.0.1:5278',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: { executablePath: process.env.CHROME_PATH || undefined, ignoreDefaultArgs: ['--hide-scrollbars'] },
  },
  projects: [{ name: 'laptop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } }],
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 5278 --strictPort',
    url: 'http://127.0.0.1:5278/login',
    reuseExistingServer: false,
    env: {
      VITE_API_MOCK: 'true',
      VITE_PAGE_MOCK: 'true',
      VITE_SHARED_DEVICE_MOCK: 'false',
      VITE_PARENT_SPOTLIGHT_EXAMPLE: 'true',
    },
    timeout: 60_000,
  },
})
