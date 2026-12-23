import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test } from '@playwright/test';
import { checkScreen, watch } from './support';

// M-49: Delete my account, as on the board Muheez approved, with sample data at 390, 820 and 1440 in the three looks.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`M-49: Delete my account in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/dev/you/delete?week');
    const shown = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(shown).toBe(look);
    else test.skip(look !== 'plain' && shown !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    await expect(page.getByText('296 days of ticks, reviews and plans')).toBeVisible();
    await expect(page.getByText('42 coins, 2 medals and their certificates')).toBeVisible();
    for (const target of await page.locator('a:visible, button:visible, input:visible').all()) {
      const box = await target.boundingBox();
      if (box && !(await target.evaluate((el) => el.textContent === 'Skip to content'))) expect(Math.round(box.height), (await target.textContent()) ?? '').toBeGreaterThanOrEqual(44);
    }
    await checkScreen(page, testInfo, seen, `delete-account-${look}`, 'Delete my account');
    await page.evaluate(axe);
    const violations = await page.evaluate(async () =>
      (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string }> }> } }).axe.run({ runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] })).violations.map((v) => v.id));
    expect(violations).toEqual([]);

    await page.getByLabel('Type DELETE to confirm').fill('DELETE');
    await expect(page.getByRole('button', { name: 'Delete my account' })).toBeEnabled();
    await expect(page.getByText('The button wakes up when you type DELETE.')).toHaveCount(0);
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(seen.pageErrors).toEqual([]);
  });
}
