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
    await expect(start.getByRole('button', { name: 'Share with WMT, Aisha' })).toBeVisible();
    const win = page.getByRole('article').filter({ hasText: 'Yusuf' });
    await expect(win.getByText('Green belt · Al-Noor family')).toBeVisible();
    await expect(win.getByText('3 Dec · Only members see this')).toBeVisible();
    await expect(win.getByText('You and 11 others said Maa shaa Allaah')).toBeVisible();
    await expect(win.getByRole('button', { name: '6 comments' })).toBeVisible();
    await expect(win.getByRole('button', { name: 'Saved' })).toHaveAttribute('aria-pressed', 'true');
    await expect(win.getByText('Maa shaa Allaah, that’s the push I needed.')).toBeVisible();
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

  // UX-COMMUNITY (the UX Auditor on #27, 22 Dec): the post page and New post.
  test(`UX-COMMUNITY: a post's comments and New post in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/dev/community/post/sample');
    const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(showing).toBe(look);
    else test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');

    const send = page.getByRole('button', { name: 'Send' });
    await expect(send).toBeDisabled();
    await checkScreen(page, testInfo, seen, `community-post-${look}`, 'Post');
    await noAxeFailures(page, 'post');
    // Reply moves to the box; a longer comment grows it, without a sideways scroll.
    await page.getByRole('button', { name: 'Reply to Aisha' }).click();
    const box = page.getByRole('textbox', { name: 'Reply to Aisha' });
    await expect(box).toBeFocused();
    const before = (await box.boundingBox())!.height;
    await box.fill('I block it out as a meeting, and nobody has ever asked me about it. It has helped a lot these last weeks, even on busy days with no gaps at all between calls.\n\nTry it for a week.');
    expect((await box.boundingBox())!.height).toBeGreaterThan(before);
    await expect(send).toBeEnabled();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await noAxeFailures(page, 'reply');

    await page.goto('/dev/community/new');
    // N-42: the member picks the kind. All of WMT is the one choice made for them, shown on its button (NEW-POST: the
    // choice itself is in a sheet).
    await expect(page.getByRole('radio', { checked: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Who sees it: All of WMT' })).toBeVisible();
    await expect(page.getByRole('switch')).toHaveCount(0);
    await checkScreen(page, testInfo, seen, `community-new-${look}`, 'New post');
    await noAxeFailures(page, 'new post');
    await page.getByRole('radio', { name: 'Rant' }).check();
    await expect(page.getByRole('switch', { name: 'Show my name' })).not.toBeChecked();
    await noAxeFailures(page, 'new rant');
  });

  test(`UX-COMMUNITY: no sideways scroll on a 320px phone or at 200% text in ${look}`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== '390', 'one size is enough: the test sets its own');
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    for (const path of ['/dev/community', '/dev/family', '/dev/community/voices', '/dev/seasons', '/dev/community/post/sample', '/dev/community/new?kind=rant']) {
      for (const [width, text] of [[320, '100%'], [390, '200%']] as const) {
        await page.setViewportSize({ width, height: 700 });
        await page.goto(path);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        await page.evaluate((size) => { document.documentElement.style.fontSize = size; }, text);
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${path} at ${width}, ${text}`).toBeLessThanOrEqual(0);
      }
    }
  });
}

test('M-07: Publish, the anonymous switch and who sees it are at least 44px to tap, and the switch turns from any part of it', async ({ page }) => {
  await page.goto('/dev/community/new?kind=rant');
  const publish = page.getByRole('button', { name: 'Publish' });
  const anonymous = page.getByRole('switch', { name: 'Show my name' });
  for (const target of [publish, anonymous, page.getByRole('button', { name: /^Who sees it:/ })]) {
    const box = (await target.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeGreaterThanOrEqual(44);
  }
  const was = await anonymous.isChecked();
  await anonymous.click({ position: { x: 26, y: 2 } });
  expect(await anonymous.isChecked()).toBe(!was);
});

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

test('NEW-POST: the writing box shows a ring for the keyboard only, never for a tap', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== '390', 'a phone');
  await page.goto('/dev/community/new?kind=rant');
  const text = page.getByRole('textbox', { name: 'Your post' });
  const ring = () => text.evaluate((el) => getComputedStyle(el.closest('[class*="box"]')!).outlineStyle);
  await text.tap();
  await expect(text).toBeFocused();
  expect(await ring(), 'a tap: no line').toBe('none');
  await page.getByRole('button', { name: 'Close' }).focus();
  for (let i = 0; i < 12 && !(await text.evaluate((el) => el === document.activeElement)); i += 1) await page.keyboard.press('Tab');
  await expect(text).toBeFocused();
  expect(await ring(), 'Tab: a ring').toBe('solid');
});
