import { defineConfig } from '@playwright/test'

// Local Vite server and mocked API fixtures only. No production credentials.
export default defineConfig({
  timeout: 45_000,
  expect: { timeout: 8_000 },
  workers: 4,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'test-results/ui-preview-report' }]],
  outputDir: 'test-results/ui-preview',
  use: {
    baseURL: 'http://127.0.0.1:5173',
    browserName: 'chromium',
    headless: true,
    timezoneId: 'Europe/Moscow',
    locale: 'ru-RU',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1',
    url: 'http://127.0.0.1:5173',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
  projects: [
    {
      name: 'catalog-photo-upload',
      testDir: './e2e',
      testMatch: ['**/unified-staff.spec.ts', '**/public-content.spec.ts'],
      grep: /unified trainer form|existing trainer shows|horses: upload preview|services: upload preview|phone photos/,
    },
    {
      name: 'dashboard-ui',
      testDir: './e2e',
      testMatch: '**/dashboard.spec.ts',
      grep: /approved Duotone|workspace KPI|dashboard shift journal/,
    },
    ...[1440, 390].flatMap(width => (['light', 'dark'] as const).map(colorScheme => ({
      name: `${width}-${colorScheme}`,
      testDir: './tests/e2e',
      testMatch: 'full-crm-audit.spec.ts',
      grep: /screen \//,
      use: { viewport: { width, height: width === 390 ? 844 : 900 }, colorScheme },
    }))),
  ],
})
