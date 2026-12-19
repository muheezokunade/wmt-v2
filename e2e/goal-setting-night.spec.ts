import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, watch } from './support';

// Evaluated, not added as a script tag: the page's Content-Security-Policy (AUD-07) refuses those.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

async function noAxeFailures(page: Page, name: string) {
  await page.evaluate(axe);
  expect(await page.evaluate(async () => (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: unknown }> }> }> } }).axe.run({
    rules: { region: { enabled: false } },
  })).violations.map((v) => `${v.id}: ${JSON.stringify(v.nodes.map((n) => n.target))}`)), name).toEqual([]);
}

// GSN-2027, no sign-in and nothing saved (/dev/2027 has a fixed clock): the 2027 Goal-Setting Night page in each look,
// the field errors, and the screen after registering.
for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`GSN-2027: the Goal-Setting Night page in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/dev/2027');
    const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(showing).toBe(look);
    else test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');

    await expect(page.getByRole('heading', { level: 1, name: 'Goal-Setting Night' })).toBeVisible();
    await expect(page.getByText('Wednesday 30 December · 8:00pm WAT').first()).toBeVisible();
    await checkScreen(page, testInfo, seen, `gsn-2027-${look}`, 'Goal-Setting Night');
    await noAxeFailures(page, 'gsn page');

    await page.getByRole('button', { name: 'Save my place' }).click();
    await expect(page.getByText('Add your first name.')).toBeVisible();
    await expect(page.getByLabel('First name')).toBeFocused();

    await page.getByLabel('First name').fill('Aisha');
    await page.getByLabel('Last name').fill('Bello');
    await page.getByLabel('Email').fill('aisha@example.test');
    await page.getByLabel('WhatsApp number').fill('08100000000');
    await page.getByLabel('Sister').check();
    await page.getByLabel('Faith').check();
    await page.getByRole('button', { name: 'Save my place' }).click();
    await expect(page.getByText('Your place is saved')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Join the WhatsApp group' })).toHaveAttribute('href', /^https:\/\/chat\.whatsapp\.com\//);
    await expect(page.getByRole('link', { name: 'Add to calendar' })).toHaveAttribute('href', '/events/gsn-2027.ics');
    await checkScreen(page, testInfo, seen, `gsn-2027-done-${look}`);
    await noAxeFailures(page, 'gsn done');
  });
}
