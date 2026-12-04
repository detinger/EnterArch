import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end checks for the offline publishing path (PLAN.md 2.9, 4.4 item 4).
 * The published file is opened over file:// with every non-file request aborted.
 * global-setup builds apps/viewer when dist/viewer-template.html is missing.
 */
const here = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  testDir: here,
  testMatch: '**/*.spec.ts',
  globalSetup: fileURLToPath(new URL('./global-setup.ts', import.meta.url)),
  outputDir: fileURLToPath(new URL('../../test-results/e2e', import.meta.url)),
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'line' : 'list',
  timeout: 60_000,
  use: {
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    /** Safari measures nodes differently; dragging bugs showed only there (modeler-drag.spec.ts). */
    { name: 'webkit', use: { ...devices['Desktop Safari'] }, testMatch: 'modeler-drag.spec.ts' },
  ],
  /** Studio dev server for the rendering-to-publishing slice (studio-slice.spec.ts). */
  webServer: {
    command: 'npm run dev --workspace @enterarch/studio -- --port 5181 --strictPort',
    cwd: fileURLToPath(new URL('../../', import.meta.url)),
    url: 'http://localhost:5181/',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
