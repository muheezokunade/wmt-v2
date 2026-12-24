import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test } from '@playwright/test';
import { checkScreen, watch } from './support';

// B-02: what a missed day still asks for is the first thing in Notifications. Sample data, no sign-in, at 390, 820 and
// 1440 in Plain, Dawn and Dusk.
const axeSource = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`B-02: the missed-day card leads Notifications in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/dev/today/notifications?due&slept');
    const shown = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    test.skip(look !== 'plain' && shown !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');

    const todo = page.getByRole('region', { name: 'To do' });
    await expect(todo).toContainText(/You missed yesterday\. Record your voice note by \d{1,2}:\d{2}am/);
    const first = await todo.boundingBox();
    const list = await page.getByRole('region', { name: 'Today' }).boundingBox();
    expect(first!.y + first!.height).toBeLessThanOrEqual(list!.y);
    for (const target of [todo.getByRole('link', { name: 'Record voice note' }), todo.getByRole('button', { name: 'I slept off' })]) {
      expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await checkScreen(page, testInfo, seen, `owed-in-notifications-${look}`, 'Notifications');
    await page.evaluate(axeSource);
    const violations = await page.evaluate(async () =>
      (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string }> }> } }).axe.run({ runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] })).violations.map((v) => v.id));
    expect(violations).toEqual([]);
  });
}

test('the words of "Did you genuinely sleep off?" can all be read when it opens from Notifications', async ({ page }) => {
  await page.goto('/dev/today/notifications?due&slept');
  await page.getByRole('region', { name: 'To do' }).getByRole('button', { name: 'I slept off' }).click();
  const words = page.getByRole('dialog', { name: 'Did you genuinely sleep off?' }).getByText('Allaah is witness to what you say.').locator('..');
  await expect(words).toBeVisible();
  expect(await words.evaluate((p) => p.scrollWidth - p.clientWidth)).toBe(0);
});
