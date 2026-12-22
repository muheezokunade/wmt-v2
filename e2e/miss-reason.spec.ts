import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test } from '@playwright/test';
import { checkScreen, watch } from './support';

// Evaluated, not added as a script tag: the page's Content-Security-Policy (AUD-07) refuses those.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

const REASONS = [
  ['must', 'A MUST not done: a missed day.'],
  ['overdue', 'Something overdue: a missed day.'],
  ['under', 'Under 80%: a missed day.'],
] as const;

// MISS-REASON (#27, second audit): Today after the lock on a missed day says why, with sample data and no sign-in,
// in each look at 390, 820 and 1440.
for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`MISS-REASON: a missed day says why in ${look}`, async ({ page }, testInfo) => {
    test.slow();
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    for (const [reason, line] of REASONS) {
      await page.goto(`/dev/today?locked=${reason}`);
      const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
      if (process.env.LOOKS_ON === '1') expect(showing).toBe(look);
      else test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
      await expect(page.getByText(line)).toBeVisible();
      await expect(page.getByText(/^Perfect day/)).toHaveCount(0);
      await checkScreen(page, testInfo, seen, `miss-reason-${reason}-${look}`);
      await page.evaluate(axe);
      expect(await page.evaluate(async () => (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: unknown }> }> }> } }).axe.run({
        // The previews stand alone, without the app's own <main>.
        rules: { region: { enabled: false }, 'landmark-one-main': { enabled: false } },
      })).violations.map((v) => `${v.id}: ${JSON.stringify(v.nodes.map((n) => n.target))}`)), `${reason} in ${look}`).toEqual([]);
    }
  });
}
