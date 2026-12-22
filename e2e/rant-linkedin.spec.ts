import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, watch } from './support';

// Evaluated, not added as a script tag: the page's Content-Security-Policy (AUD-07) refuses those.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

async function noAxeFailures(page: Page, name: string) {
  await page.evaluate(axe);
  expect(await page.evaluate(async () => (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: unknown }> }> }> } }).axe.run({
    rules: { region: { enabled: false }, 'landmark-one-main': { enabled: false } },
  })).violations.map((v) => `${v.id}: ${JSON.stringify(v.nodes.map((n) => n.target))}`)), name).toEqual([]);
}

// RANT-LINKEDIN (#27, Reviewer 20 Dec): the feed like LinkedIn, sample data and no sign-in, in each look.
for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`RANT-LINKEDIN: the feed in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/dev/community');
    const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(showing).toBe(look);
    else test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');

    const start = page.getByRole('region', { name: 'Start a post' });
    await expect(start.getByRole('button', { name: 'What’s weighing on you today?' })).toBeVisible();
    const win = page.getByRole('article').filter({ hasText: 'Yusuf' });
    await expect(win.getByText('Green belt · Al-Noor · 3 Dec')).toBeVisible();
    await expect(win.getByText('You and 11 others said Maa shaa Allaah')).toBeVisible();
    await expect(win.getByRole('button', { name: '6 comments' })).toBeVisible();
    await expect(win.getByRole('button', { name: 'Saved' })).toHaveAttribute('aria-pressed', 'true');
    await expect(win.getByText('MashaAllah, that’s the push I needed.')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    // RANT-LINKEDIN-R1 (Reviewer on #616): the start card and every post are opaque, so no photo shows behind their text.
    const posts = page.getByRole('article').filter({ has: page.getByRole('button', { name: /^(Save|Saved)$/ }) });
    await expect(posts.first()).toBeVisible();
    const seeThrough = await posts.or(start).evaluateAll((els) => els
      .map((el) => getComputedStyle(el).backgroundColor)
      .filter((colour) => { const alpha = /rgba?\([^)]*,\s*([\d.]+)\)$/.exec(colour)?.[1]; return colour === 'transparent' || (alpha !== undefined && Number(alpha) < 1); }));
    expect(seeThrough, `${look}: see-through cards`).toEqual([]);
    await checkScreen(page, testInfo, seen, `rant-linkedin-${look}`, 'Community');
    await noAxeFailures(page, 'feed');

    await start.getByRole('button', { name: 'Win' }).click();
    await expect(page).toHaveURL(/\/dev\/community\/new\?kind=wins$/);
  });
}

test('SPELLING: the four buttons and the line above stay on one line each on a narrow phone', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== '390', 'it sets its own widths');
  for (const width of [360, 375, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/dev/community');
    const win = page.getByRole('article').filter({ hasText: 'Yusuf' });
    await expect(win.getByRole('button', { name: 'Maa shaa Allaah' })).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    for (const words of [win.getByRole('button', { name: 'Maa shaa Allaah' }).locator('span'), win.getByText('You and 11 others said Maa shaa Allaah')]) {
      const lines = await words.evaluate((el) => { const r = document.createRange(); r.selectNodeContents(el); return r.getClientRects().length; });
      expect(lines, `${width}`).toBe(1);
    }
    const tops = await win.getByRole('button', { name: /^(Maa shaa Allaah|Comment|Share|Saved)$/ }).evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
    expect(new Set(tops).size, `${width}: one row`).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
});
