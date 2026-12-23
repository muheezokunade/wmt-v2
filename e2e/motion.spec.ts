import { expect, test, type Page } from '@playwright/test';
import { checkScreen, watch } from './support';

// UI-MOTION (Reviewer, 18 Dec): hold to confirm, progress buttons, the sliding tab bar and look highlight,
// and the switch squash, at 390, 820 and 1440 in Plain, Dawn and Dusk, then with reduce motion on.
// Runs only against a build with the motion switch on (e2e-local's "UI-MOTION" step sets MOTION_ON).
const LOOKS = ['plain', 'dawn', 'dusk'] as const;

/** Every running transition or animation on the page, in ms, except the hold fill (600 ms by design). */
async function longestMotion(page: Page): Promise<number> {
  return page.evaluate(() => {
    const ms = (v: string) => Math.max(0, ...v.split(',').map((x) => (x.trim().endsWith('ms') ? parseFloat(x) : parseFloat(x) * 1000) || 0));
    let longest = 0;
    for (const el of document.querySelectorAll<HTMLElement>('body *')) {
      if (el.matches('[data-hold]')) continue;
      for (const pseudo of [null, '::before', '::after']) {
        const c = getComputedStyle(el, pseudo);
        // Skeleton's shimmer (1.2 s) is older than UI-MOTION and still under reduce motion; it isn't one of these.
        if (c.animationName.includes('shimmer')) continue;
        if (c.transitionProperty !== 'none' && c.transitionProperty !== 'all') longest = Math.max(longest, ms(c.transitionDuration));
        if (c.animationName !== 'none') longest = Math.max(longest, ms(c.animationDuration));
      }
    }
    return longest;
  });
}

async function holdFor(page: Page, name: string, ms: number) {
  const box = await page.getByRole('button', { name }).boundingBox();
  if (!box) throw new Error(`no button ${name}`);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(ms);
  await page.mouse.up();
}

for (const look of LOOKS) {
  test(`UI-MOTION: the animations in ${look}`, async ({ page }, testInfo) => {
    test.skip(process.env.MOTION_ON !== '1', 'needs a build with the motion switch on');
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/dev/motion');
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'on');
    await expect(page.getByTestId('motion-state')).toHaveText('Motion on');

    // Hold to confirm: letting go early does nothing; holding past 600 ms confirms; the keyboard confirms at once.
    await expect(page.getByText('Press and hold')).toBeVisible();
    await holdFor(page, 'Delete the sample', 250);
    await expect(page.getByRole('status').filter({ hasText: 'Confirmed' })).toHaveText('Confirmed 0 times');
    await holdFor(page, 'Delete the sample', 800);
    await expect(page.getByRole('status').filter({ hasText: 'Confirmed' })).toHaveText('Confirmed 1 time');
    await page.getByRole('button', { name: 'Delete the sample' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('status').filter({ hasText: 'Confirmed' })).toHaveText('Confirmed 2 times');

    // Progress button: it fills while it works, then shows a tick, then its label again.
    const save = page.getByRole('button', { name: /Save the sample|Saving/ });
    await save.click();
    await expect(page.locator('[data-progress="busy"]')).toBeVisible();
    await expect(page.locator('[data-progress="done"]')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Done' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save the sample' })).toBeVisible();

    // The switch squashes after a flip, in 200 ms.
    const sw = page.getByRole('switch', { name: 'Sample reminder' });
    await sw.click();
    await expect(sw).toHaveAttribute('data-moved', 'true');
    expect(await sw.evaluate((el) => getComputedStyle(el, '::after').animationName)).toContain('squash-on');

    // The tab bar slides to the chosen tab.
    const pill = page.locator('[role="tablist"] > span[aria-hidden="true"]');
    await expect(pill).toHaveCount(1);
    const before = await pill.evaluate((el) => el.style.transform);
    await page.getByRole('tab', { name: 'Voice notes' }).click();
    await expect.poll(() => pill.evaluate((el) => el.style.transform)).not.toBe(before);

    // Nothing new runs longer than 300 ms (the hold fill aside).
    expect(await longestMotion(page)).toBeLessThanOrEqual(300);
    await checkScreen(page, testInfo, seen, `motion-${look}`, 'Motion');

    // The real places: Sign out on You is held; the look picker's highlight slides.
    await page.goto('/dev/you');
    await expect(page.getByRole('button', { name: 'Sign out' })).toHaveAttribute('aria-describedby', /.+/);
    await expect(page.getByText('Press and hold')).toBeVisible();
    await page.goto('/dev/you/settings');
    const highlight = page.locator('[role="radiogroup"][data-pill] > span[aria-hidden="true"]');
    if (await page.getByRole('heading', { name: 'Look' }).count()) {
      await expect(highlight).toHaveCount(1);
      const from = await highlight.evaluate((el) => el.style.transform);
      await page.getByRole('radio', { name: /Dusk/ }).check();
      await expect.poll(() => highlight.evaluate((el) => el.style.transform)).not.toBe(from);
    }
    // The same Tabs as Community's (whose preview draws its own header): Goals' views.
    await page.goto('/dev/goals');
    await expect(page.locator('[role="tablist"][data-pill]')).toHaveCount(1);
  });
}

test('UI-MOTION: with reduce motion on, nothing moves and every control acts as before', async ({ page }) => {
  test.skip(process.env.MOTION_ON !== '1', 'needs a build with the motion switch on');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/dev/motion');
  await expect(page.getByTestId('motion-state')).toHaveText('Motion off (reduce motion)');

  // A plain tap confirms, with no hold and no hint.
  await page.getByRole('button', { name: 'Delete the sample' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Confirmed' })).toHaveText('Confirmed 1 time');
  await expect(page.getByText('Press and hold')).toHaveCount(0);

  // No progress fill, no squash, no sliding bar.
  await page.getByRole('button', { name: 'Save the sample' }).click();
  await expect(page.locator('[data-progress]')).toHaveCount(0);
  const sw = page.getByRole('switch', { name: 'Sample reminder' });
  await sw.click();
  await expect(sw).not.toHaveAttribute('data-moved', /.*/);
  await expect(page.locator('[role="tablist"][data-pill]')).toHaveCount(0);
  await page.goto('/dev/you');
  await expect(page.getByText('Press and hold')).toHaveCount(0);
});

// Both were measured before their row became the thing they're placed against, so on first opening they sat elsewhere.
test('UI-MOTION: the look highlight and the tab bar sit on the chosen one as soon as the page opens', async ({ page }) => {
  test.skip(!process.env.MOTION_ON, 'needs a build with the motion switch on');
  await page.addInitScript(() => { if (!localStorage.getItem('wmt.look')) localStorage.setItem('wmt.look', 'dusk'); });
  /** The highlight's box against the chosen one's. */
  const apart = (mark: string, chosen: string) => page.evaluate(([m, c]) => {
    const a = document.querySelector(m)?.getBoundingClientRect();
    const b = document.querySelector(c)?.getBoundingClientRect();
    return a && b ? Math.max(Math.abs(a.left - b.left), Math.abs(a.bottom - b.bottom), Math.abs(a.width - b.width)) : 999;
  }, [mark, chosen] as const);
  await page.goto('/dev/you/settings');
  await expect.poll(() => apart('[data-pill] > span[aria-hidden="true"]', '[data-choice="dusk"]')).toBeLessThanOrEqual(3);
  await page.evaluate(() => localStorage.setItem('wmt.look', 'plain'));
  await page.goto('/dev/motion');
  await expect(page.locator('[role="tablist"][data-pill]')).toBeVisible();
  await expect.poll(() => apart('[role="tablist"][data-pill] > span[aria-hidden="true"]', '[role="tablist"] [aria-selected="true"]')).toBeLessThanOrEqual(3);
});
