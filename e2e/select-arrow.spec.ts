import { expect, test } from './helpers/test';
import { hasMember, signIn } from './support';

// N-02 (UX audit, 22 Dec): in Plain, some dropdowns lost their arrow and looked like text boxes.
// GOAL-STEPS: a goal is set without a dropdown now; the one-page form, for a build with the switch off, is at /dev/goals/new.
const SCREENS = ['/dev/goals/new', '/grow/money', '/grow/quran/focus', '/grow/quran', '/community/new', '/you/settings'];

test('N-02: every dropdown in Plain has its arrow, with room for it', async ({ page }) => {
  test.skip(!hasMember(), 'needs the test member');
  await signIn(page);
  await page.addInitScript(() => window.localStorage.setItem('wmt.look', 'plain'));
  let seen = 0;
  for (const path of SCREENS) {
    await page.goto(path);
    await expect(page.locator('h1').first()).toBeVisible();
    await page.locator('details').evaluateAll((all) => all.forEach((el) => el.setAttribute('open', '')));
    // GOAL-LOOK: an action's time, and its dropdown, are behind "More options".
    if (path === '/dev/goals/new') await page.getByRole('button', { name: /^More options/ }).first().click();
    if (path === '/you/settings' || path === '/dev/goals/new') await expect(page.locator('select').first()).toBeAttached();
    const wrong = await page.locator('select').evaluateAll((all) => all.flatMap((el) => {
      const style = getComputedStyle(el);
      return style.backgroundImage.includes('svg') && style.backgroundRepeat === 'no-repeat' && parseFloat(style.paddingRight) >= 32 ? [] : [el.id || el.className];
    }));
    expect(wrong, path).toEqual([]);
    seen += await page.locator('select').count();
  }
  expect(seen).toBeGreaterThan(3);
});
