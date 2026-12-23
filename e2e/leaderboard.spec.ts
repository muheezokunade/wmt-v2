import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, watch } from './support';

const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
async function noAxeFailures(page: Page, name: string) {
  await page.evaluate(axe);
  expect(await page.evaluate(async () => (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: unknown }> }> }> } }).axe.run({
    rules: { region: { enabled: false }, 'landmark-one-main': { enabled: false } },
  })).violations.map((v) => `${v.id}: ${JSON.stringify(v.nodes.map((n) => n.target))}`)), name).toEqual([]);
}

// LEADERBOARD: sample people, no sign-in, in each look.
for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`LEADERBOARD: 80 people, my place in view, in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/dev/community/leaderboard?people=80');
    const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(showing).toBe(look);
    else test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    await expect(page.getByRole('list', { name: 'Today' }).getByRole('listitem')).toHaveCount(50);
    const mine = page.getByRole('group', { name: 'Your place' });
    await expect(mine).toBeInViewport();
    await checkScreen(page, testInfo, seen, `leaderboard-${look}`, 'Leaderboard');
    await noAxeFailures(page, 'today');
    // My own line comes into view, and the pinned one goes.
    await page.getByRole('list', { name: 'Today' }).getByText('You', { exact: true }).evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await expect(mine).toHaveCount(0);
    await page.getByRole('button', { name: 'Show more' }).click();
    await expect(page.getByRole('list', { name: 'Today' }).getByRole('listitem')).toHaveCount(80);
    await page.getByRole('tab', { name: 'Defaulters' }).click();
    await expect(page.getByRole('radiogroup', { name: 'Period' })).toHaveCount(0);
    await noAxeFailures(page, 'defaulters');
  });
}

test('LEADERBOARD: nothing runs off a small phone, at large text too', async ({ page }) => {
  test.skip(test.info().project.name !== '390', 'sets its own sizes');
  for (const [width, text] of [[320, 100], [360, 200], [390, 150]] as const) {
    await page.setViewportSize({ width, height: 640 });
    for (const tab of ['today', 'streak', 'misses', 'defaulters']) {
      await page.goto(`/dev/community/leaderboard?people=80&tab=${tab}`);
      await expect(page.getByRole('list').first()).toBeVisible();
      await page.evaluate((t) => { document.documentElement.style.fontSize = `${t}%`; }, text);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${tab} at ${width}, ${text}%`).toBeLessThanOrEqual(0);
    }
  }
});
