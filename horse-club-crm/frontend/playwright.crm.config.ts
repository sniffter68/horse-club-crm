import { defineConfig } from '@playwright/test'
export default defineConfig({
  projects: [
    { name: 'live', testMatch: '**/*.live.spec.ts' },
    { name: 'service-direction', testMatch: '**/service-direction.spec.ts' },
    { name: 'operational-reset', testMatch: '**/operational-reset.spec.ts' },
    { name: 'mock', testMatch: ['**/unified-staff.spec.ts', '**/shift-templates-finance.spec.ts', '**/weekly-settings.spec.ts', '**/horse-service-availability.spec.ts', '**/boarding-cash-corrections.spec.ts', '**/lesson-changes.spec.ts', '**/trainer-commission.spec.ts', '**/trainer-identity.spec.ts', '**/trainer-statements.spec.ts', '**/workspace.spec.ts', '**/trainer-tma.spec.ts', '**/crm-update.spec.ts', '**/schedule-interactions.spec.ts', '**/schedule-v2-visual.spec.ts', '**/live-search.spec.ts', '**/table-columns.spec.ts', '**/staff-payroll-lock.spec.ts', '**/staff-lifecycle.spec.ts', '**/staff-toggles.spec.ts', '**/client-preferences.spec.ts', '**/entity-edit.spec.ts', '**/client-archive.spec.ts', '**/horse-archive.spec.ts', '**/horse-v2.spec.ts', '**/lead-notifications.spec.ts', '**/lesson-payments.spec.ts', '**/dashboard.spec.ts', '**/website-editor.spec.ts', '**/module-access.spec.ts', '**/stall-map.spec.ts', '**/s3-01.spec.ts', '**/clients-memberships.spec.ts', '**/client-card-v2.spec.ts', '**/membership-sorting.spec.ts', '**/horse-workload.spec.ts', '**/horse-replacement.spec.ts', '**/vet-log.spec.ts', '**/vet-records.spec.ts', '**/role-access.spec.ts', '**/telegram-link.spec.ts', '**/vk-link.spec.ts', '**/vk-settings.spec.ts', '**/quick-boarding.spec.ts', '**/triad-booking.spec.ts', '**/cash-desk.spec.ts', '**/lead-conversion.spec.ts', '**/public-content.spec.ts'] },
  ],
  testDir: './e2e', workers: 1, timeout: 20000,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: { baseURL: process.env.CRM_TEST_BASE_URL || 'http://localhost:5173', channel: 'msedge', headless: true, screenshot: 'only-on-failure' },
})
