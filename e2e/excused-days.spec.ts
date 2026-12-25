import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, watch } from './support';

// Evaluated, not added as a script tag: the page's Content-Security-Policy (AUD-07) refuses those.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

async function noAxeFailures(page: Page, name: string) {
  await page.evaluate(axe);
  expect(await page.evaluate(async () => (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: unknown }> }> }> } }).axe.run({
    // The previews stand alone, without the app's own <main>.
    rules: { region: { enabled: false }, 'landmark-one-main': { enabled: false } },
  })).violations.map((v) => `${v.id}: ${JSON.stringify(v.nodes.map((n) => n.target))}`)), name).toEqual([]);
}

// EXCUSED-2 (#27, Reviewer 20 Dec): excused days on her account, sample data and no sign-in, in each look at 390, 820 and 1440.
for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`EXCUSED-2: excused days on Today and in the goal editor in ${look}`, async ({ page }, testInfo) => {
    test.slow();
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);

    await page.goto('/dev/today?sister&excused');
    const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(showing).toBe(look);
    else test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    await expect(page.getByText(/^Until \w{3} \d+ \w{3} · your streak is safe$/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'End now' })).toBeVisible();
    await expect(page.getByRole('checkbox', { name: /^Remember Allaah, Asr time/ })).toBeVisible();
    const aside = page.getByRole('region', { name: 'Paused while you’re excused' });
    await expect(aside.getByText('Tahajjud')).toBeVisible();
    await expect(aside.getByRole('checkbox')).toHaveCount(0);
    await checkScreen(page, testInfo, seen, `excused-today-${look}`, 'Today');
    await noAxeFailures(page, 'today on excused days');

    await page.goto('/dev/today?sister');
    await page.getByRole('button', { name: 'Start excused days' }).click();
    const sheet = page.getByRole('dialog', { name: 'When do you expect to be back?' });
    await expect(sheet.getByLabel('Back on', { exact: true })).toBeVisible();
    await noAxeFailures(page, 'start excused days');

    await page.goto('/dev/today');
    await expect(page.getByRole('checkbox', { name: /Asr/ }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Start excused days' })).toHaveCount(0);

    await page.goto('/dev/goals/new?sister');
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await expect(page.getByRole('switch', { name: /^Skip on excused days/ })).toBeVisible();
    await checkScreen(page, testInfo, seen, `excused-goal-${look}`, 'New goal');
    await noAxeFailures(page, 'goal editor for a sister');

    await page.goto('/dev/goals/new');
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await expect(page.getByRole('switch', { name: 'MUST', exact: true })).toBeVisible();
    await expect(page.getByRole('switch', { name: /^Skip on excused days/ })).toHaveCount(0);
  });
}
