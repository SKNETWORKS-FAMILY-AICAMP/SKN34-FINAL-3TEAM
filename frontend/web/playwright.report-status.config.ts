import { defineConfig } from '@playwright/test'
import base from './playwright.config.ts'
import { parentTourSeenState } from './tests/support/parentTour.ts'

export default defineConfig({
  ...base,
  testMatch: /(?:reportFailureStatus|dailyReportSummary|reportWorkspace)\.spec\.ts/,
  use: { ...base.use, baseURL: 'http://127.0.0.1:5291', storageState: parentTourSeenState('http://127.0.0.1:5291') },
  webServer: {
    command: 'node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5291 --strictPort',
    url: 'http://127.0.0.1:5291/login',
    reuseExistingServer: false,
    env: { VITE_API_MOCK: 'true', VITE_SHARED_DEVICE_MOCK: 'false' },
    timeout: 60_000,
  },
})
