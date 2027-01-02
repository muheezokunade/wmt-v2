import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from './helpers/test';
import { checkScreen, watch } from './support';

const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
async function noAxeFailures(page: Page, name: string) {
  await page.evaluate(axe);
  expect(await page.evaluate(async () => (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: unknown }> }> }> } }).axe.run({
    rules: { region: { enabled: false }, 'landmark-one-main': { enabled: false } },
  })).violations.map((v) => `${v.id}: ${JSON.stringify(v.nodes.map((n) => n.target))}`)), name).toEqual([]);
}

// LEADERBOARD: sample people, no sign-in, in each look. A closed day by exact %, letters for hidden names; an admin sees the names.
for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`LEADERBOARD: 80 people, today without names and yesterday by %, in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/dev/community/leaderboard?people=80');
    const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(showing).toBe(look);
    else test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    const today = page.getByRole('region', { name: 'Today so far' });
    await expect(today).toContainText(/You're \d+(st|nd|rd|th) of \d+/);
    await expect(page.getByRole('img', { name: /^Everyone so far: / })).toBeVisible();
    await expect(page.getByRole('listitem')).toHaveCount(0);
    await checkScreen(page, testInfo, seen, `leaderboard-${look}`, 'Leaderboard');
    await noAxeFailures(page, 'today');

    await page.getByRole('button', { name: 'Yesterday' }).click();
    const rows = page.getByRole('list', { name: 'Results' }).getByRole('listitem');
    await expect(rows).toHaveCount(50);
    await expect(rows.filter({ hasText: 'Member A' })).toHaveCount(1);
    await expect(page.getByText('Hidden from members')).toHaveCount(0);
    const mine = page.getByRole('group', { name: 'Your place' });
    await page.getByRole('button', { name: 'Show more' }).click();
    await expect.poll(() => rows.count()).toBeGreaterThan(50);
    // My own line comes into view, and the pinned one goes.
    await rows.getByText('You', { exact: true }).evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await expect(mine).toHaveCount(0);
    await noAxeFailures(page, 'yesterday');
    await page.getByRole('tab', { name: 'Defaulters' }).click();
    await expect(page.getByRole('radiogroup', { name: 'Period' })).toHaveCount(0);
    await noAxeFailures(page, 'defaulters');

    await page.goto('/dev/community/leaderboard?people=80&admin');
    await expect(page.getByRole('list', { name: 'Everyone today' }).getByText('Hidden from members').first()).toBeVisible();
    await expect(page.getByText(/^Member [A-Z]$/)).toHaveCount(0);
    await noAxeFailures(page, 'today, an admin');
  });
}

// One test a size: eight pages each, which is as much as a slow runner loads in a test's time.
for (const [width, text] of [[320, 100], [320, 200], [360, 200], [390, 150]] as const) {
  test(`LEADERBOARD: nothing runs off a phone ${width} wide at ${text}% text`, async ({ page }) => {
    test.skip(test.info().project.name !== '390', 'sets its own sizes');
    await page.setViewportSize({ width, height: 640 });
    for (const ask of ['tab=today', 'tab=today&admin', 'tab=today&day=2027-01-12', 'tab=today&day=2027-01-12&admin', 'tab=today&by=week&steps', 'tab=streak', 'tab=misses&day=2027-01-12', 'tab=defaulters']) {
      await page.goto(`/dev/community/leaderboard?people=80&${ask}`);
      await expect(ask === 'tab=today' ? page.getByRole('region', { name: 'Today so far' }) : page.getByRole('list').first()).toBeVisible();
      await page.evaluate((t) => { document.documentElement.style.fontSize = `${t}%`; }, text);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${ask} at ${width}, ${text}%`).toBeLessThanOrEqual(0);
    }
  });
}
