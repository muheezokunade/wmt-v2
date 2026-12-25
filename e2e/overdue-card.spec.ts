import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, watch } from './support';

// OVERDUE-UX (#27, 19 Dec): when ticking is blocked, Today's card names what is overdue and when it was due,
// with the way back first (then See what happened, MISSED-DAY-PAGE), or says plainly that the fee can't be paid here while payments are off. Sample data, no
// sign-in, at 390 in Plain, Dawn and Dusk (the Looks-on run sets LOOKS_ON=1, so Dawn and Dusk really show).
// The sample clock is pinned to 12:00 Lagos: unpinned, /dev/today locks the day at 22:00 UTC and the card isn't shown,
// so this spec failed on every branch run after 22:00 UTC (19 Dec).
const axeSource = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const LOOKS = ['plain', 'dawn', 'dusk'] as const;

async function noContrastFailures(page: Page) {
  await page.evaluate(axeSource);
  const violations = await page.evaluate(async () =>
    (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string }> }> } }).axe.run({ runOnly: ['color-contrast'] })).violations.map((v) => v.id));
  expect(violations).toEqual([]);
}

for (const look of LOOKS) {
  test(`OVERDUE-UX: blocked Today card screens in ${look}`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== '390', 'the brief asks for 390');
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);

    await page.goto('/dev/today?overdue&at=12:00');
    const shown = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(shown).toBe(look);
    else test.skip(look !== 'plain' && shown !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');

    const alert = page.getByRole('region', { name: 'Ticking is paused' });
    await expect(alert).toContainText(/^Your voice note for \w{3} \d{1,2} \w{3}, due \d{1,2}:\d{2}(am|pm) \w{3} \d{1,2} \w{3}\. Ticking is paused until it's done\./);
    await expect(alert.getByRole('link')).toHaveText(['Record voice note', 'See what happened']);
    await expect(alert.getByRole('link', { name: 'Record voice note' })).toHaveAttribute('href', '/today/item/dev-reflection');
    await expect(page.getByText(/^\d+ of \d+ done · paused until your overdue item is done$/)).toBeVisible(); // TODAY-BACK: the list's heading
    // The card fits the 390 screen: nothing sideways.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await checkScreen(page, testInfo, seen, `overdue-card-${look}`, 'Today');
    await noContrastFailures(page);

    await page.goto('/dev/today?fee&at=12:00');
    const fee = page.getByRole('region', { name: 'Ticking is paused' });
    await expect(fee).toContainText(/^Membership fee: your grace ended on \w{3} \d{1,2} \w{3}\. Ticking is paused, and payments aren't switched on in the app yet/);
    await expect(fee.getByRole('link')).toHaveCount(0);
    await expect(fee.getByRole('button')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await checkScreen(page, testInfo, seen, `overdue-fee-${look}`, 'Today');
    await noContrastFailures(page);
    expect(seen.pageErrors).toEqual([]);
  });
}
