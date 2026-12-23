// URGENT-CI (#27, 22 Dec): e2e-local.yml runs the browser tests in parts (Playwright's --shard). Its last job joins the
// parts' blob reports with this, into the same two files the one-job run wrote, so e2e-report.yml reads them as before.
// Paths are from the repository's root, as in playwright.config.ts.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
export default defineConfig({
  testDir: here,
  reporter: [
    ['html', { outputFolder: path.join(root, 'playwright-report'), open: 'never' }],
    ['json', { outputFile: path.join(root, 'test-results/results.json') }],
  ],
});
