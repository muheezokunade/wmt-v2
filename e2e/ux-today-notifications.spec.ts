import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, watch } from './support';

// UX-TODAY part 3, Notifications (N-11, N-22, P-10): rows say more on a second line and open with a chevron, the
// missed-day reminder is a voice note, unread is semibold, the digest has a time, and quiet hours have no dead
// "Change". Sample data, at 390 in Plain, Dawn and Dusk.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
// The /dev preview has no app shell, so the two landmark rules are the app layout's job; every other rule runs.
async function noAxeFailures(page: Page, name: string) {
  await page.evaluate(axe);
  const violations = await page.evaluate(async () => {
    const run = (window as unknown as { axe: { run: (ctx: Document, opts: object) => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: unknown }> }> }> } }).axe.run;
    return (await run(document, { rules: { 'landmark-one-main': { enabled: false }, region: { enabled: false } } }))
      .violations.map((v) => `${v.id}: ${JSON.stringify(v.nodes.map((n) => n.target))}`);
  });
  expect(violations, name).toEqual([]);
}

for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`UX-TODAY: Notifications in ${look}`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== '390', 'phone width');
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/dev/today/notifications');
    const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(showing).toBe(look);
    else test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    const due = page.getByRole('button', { name: /Your missed-day voice note is due/ });
    await expect(due).toContainText('5 minutes on yesterday. Due 9am.');
    await expect(page.getByText('Your reflection is due')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Daily digest/ })).toContainText(/\d:\d\d(am|pm)/);
    await expect(page.getByRole('link', { name: 'Change' })).toHaveCount(0);
    await checkScreen(page, testInfo, seen, `ux-today-notifications-${look}`, 'Notifications');
    await noAxeFailures(page, 'notifications');
  });
}
