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

// MT-02, made-up data and no sign-in, at 390, 820 and 1440. The rules, and who may save, are in mt02_owner_settings.test.sql.
for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`MT-02: Space settings screens in ${look}`, async ({ page }, testInfo) => {
    test.slow();
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    const check = async (name: string) => {
      await checkScreen(page, testInfo, seen, `space-settings-${name}-${look}`, 'Group settings');
      await noAxeFailures(page, name);
    };
    await page.goto('/dev/you/space');
    const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(showing).toBe(look);
    else test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    await expect(page.getByText('Day closes: 10pm to 11pm · Donation: none to ₦5,000')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Nothing to save' })).toBeDisabled();
    await check('full');
    await page.getByRole('group', { name: 'The day closes at' }).getByText('9pm').click();
    await page.getByLabel('Price a month (₦)').fill('');
    await expect(page.getByText('2 unsaved changes')).toBeVisible();
    // N-128: the first press lists the changes in words, the second saves.
    await page.getByRole('button', { name: 'Save 2 changes' }).click();
    await expect(page.getByText('Day closes: 9pm (was 11pm)')).toBeVisible();
    await expect(page.getByText('The rules count from today, for everyone in the group.')).toBeVisible();
    await check('checking');
    await page.getByRole('button', { name: 'Save 2 changes' }).click();
    await expect(page.getByText('Add a price of ₦100 or more.')).toBeVisible();
    await page.getByRole('button', { name: /^Stop link: member/ }).click();
    await expect(page.getByRole('button', { name: 'Stop this link' })).toBeVisible();
    await check('changing');
    await page.goto('/dev/you/space?new&free');
    await expect(page.getByText(/No links are working right now/)).toBeVisible();
    await expect(page.getByText(/it stays free until WMT approves it/)).toBeVisible();
    await expect(page.getByRole('switch', { name: /A donation/ })).toHaveCount(0);
    await check('new');
  });
}

// UX Auditor, 23 Dec: on a phone the save bar was behind the tab bar, so a tap on it opened Goals and lost the change.
test('N-128: the save bar sits on top of the tab bar, and a tap on it saves', async ({ page }, testInfo) => {
  await page.goto('/dev/you/space?shell');
  await page.getByRole('group', { name: 'The day closes at' }).getByText('9pm').click();
  const save = page.getByRole('button', { name: 'Save 1 change' });
  await expect(save).toBeInViewport();
  const at = (await save.boundingBox())!;
  if (testInfo.project.name !== '1440') {
    const tabs = (await page.getByRole('navigation', { name: 'Main' }).boundingBox())!;
    expect(at.y + at.height, 'all of the button is above the tabs').toBeLessThanOrEqual(tabs.y);
  }
  // Where a thumb lands, whatever is on top there.
  await page.mouse.click(at.x + at.width / 2, at.y + at.height - 4);
  await expect(page.getByText('Save this change?')).toBeVisible();
  expect(new URL(page.url()).pathname).toBe('/dev/you/space');
});
