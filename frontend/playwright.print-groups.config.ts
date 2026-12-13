import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  testMatch: 'print-groups.spec.ts',
  workers: 1,
  use: { browserName: 'chromium', channel: 'msedge' },
  outputDir: '../tmp/print-group-browser-results',
});
