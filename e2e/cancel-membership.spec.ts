import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test } from '@playwright/test';
import { checkScreen, watch } from './support';

// M-51: Cancel membership, as on the board Muheez approved but without the charge he took away (22 Dec). Sample data.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
// As the database gives it: the end of the paid period, which the sample membership has 30 days from now.
const quote = { in_trial: false, status: 'active', access_until: new Date(Date.now() + 30 * 86_400_000).toISOString(), days_remaining: 30, fee_kobo: 0, amount_kobo: 0, voice_notes: 0 };

for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`M-51: Cancel membership in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.route('**/rest/v1/rpc/membership_exit_quote', (route) => route.fulfill({ status: 200, json: quote, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } }));
    await page.goto('/dev/you/membership?paid');
    const shown = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(shown).toBe(look);
    else test.skip(look !== 'plain' && shown !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    await page.getByRole('button', { name: 'Cancel membership' }).click();
    const ask = page.getByRole('group', { name: 'Cancel your membership?' });
    const day = /Paid up to (\d+ \w+ \d+)\./.exec(await page.locator('body').innerText())?.[1];
    expect(day).toBeTruthy();
    await expect(ask).toContainText(`Until ${day}`); // the same day as at the top
    await expect(ask).not.toContainText('₦');
    for (const target of await ask.locator('a, button').all()) expect(Math.round((await target.boundingBox())!.height)).toBeGreaterThanOrEqual(44);
    await page.evaluate(() => window.scrollTo(0, 0));
    await checkScreen(page, testInfo, seen, `cancel-membership-${look}`, 'Membership');
    await ask.screenshot({ path: `test-results/screens/${testInfo.project.name}/cancel-card-${look}.png` });
    await page.evaluate(axe);
    const violations = await page.evaluate(async () =>
      (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string }> }> } }).axe.run({ runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] })).violations.map((v) => v.id));
    expect(violations).toEqual([]);
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await ask.getByRole('button', { name: 'Keep my membership' }).click();
    await expect(ask).toHaveCount(0);
    expect(seen.pageErrors).toEqual([]);
  });
}
