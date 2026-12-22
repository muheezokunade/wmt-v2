import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test } from '@playwright/test';
import { checkScreen, watch } from './support';

// B-02 (UX audit, 22 Dec): a missed day's notice is right under Today's header, on the first screen. Sample data, no
// sign-in; the sample clock is pinned to noon in Lagos, before the lock.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`B-02: the missed-day notice is on the first screen, in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/dev/today?due&slept&at=12:00');
    const shown = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(shown).toBe(look);
    else test.skip(look !== 'plain' && shown !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');

    const notice = page.getByRole('region', { name: 'Missed day' });
    await expect(notice).toContainText(/You missed yesterday\. Record your voice note by 9:00am/);
    const box = (await notice.boundingBox())!;
    const header = (await page.locator('header').first().boundingBox())!;
    expect(box.y - (header.y + header.height)).toBeLessThanOrEqual(24);
    expect(box.y + box.height).toBeLessThan(page.viewportSize()!.height);
    const action = notice.getByRole('link', { name: 'Record voice note' });
    await expect(action).toHaveAttribute('href', '/today/item/dev-reflection');
    for (const control of [action, notice.getByRole('button', { name: 'I slept off' }), notice.getByRole('button', { name: 'Later' })]) {
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    await checkScreen(page, testInfo, seen, `missed-notice-${look}`, 'Today');
    await page.evaluate(axe);
    const violations = await page.evaluate(async () =>
      (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string }> }> } }).axe.run({
        // The tab bar covers part of whichever row is at its edge until she scrolls (A11Y-TARGET); /dev has no landmarks.
        rules: { 'target-size': { enabled: false }, region: { enabled: false }, 'landmark-one-main': { enabled: false } },
      })).violations.map((v) => v.id));
    expect(violations).toEqual([]);

    // "Later" puts it away for the day.
    await notice.getByRole('button', { name: 'Later' }).click();
    await expect(notice).toHaveCount(0);
  });
}
