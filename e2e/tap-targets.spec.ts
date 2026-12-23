import { expect, test, type Page } from '@playwright/test';
import { hasMember, signIn } from './support';

// UX-SYSTEM, M-07 (UX audit, 22 Dec): controls smaller than 44 by 44. Today's and the month plan's are A11Y-TARGET's
// (#682), the goal editor's UX-GOALS' (#701), the composer's Community's (#636) and the course form's Learn's (#708).
const SCREENS = ['/welcome/1', '/welcome/4', '/today/week', '/goals', '/goals/year', '/grow/quran', '/grow/quran/index', '/grow/money/new', '/you/settings'];

/** Every control under 44px. A link inside a sentence may be the height of its line (WCAG 2.5.8). */
const small = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('a[href], button, input:not([type=hidden]), select, summary, [role=tab]')].flatMap((el) => {
  if (el.closest('p') && getComputedStyle(el).display === 'inline') return [];
  const { width, height } = el.getBoundingClientRect();
  const { width: labelWide, height: labelHigh } = (el.matches('[type=checkbox], [type=radio], [type=file]') && el.closest('label') || el).getBoundingClientRect();
  if (!width || !height || getComputedStyle(el).visibility === 'hidden') return [];
  return labelWide >= 43.5 && labelHigh >= 43.5 ? [] : [`${Math.round(labelWide)}x${Math.round(labelHigh)} ${el.getAttribute('aria-label') ?? el.textContent}`];
}));

test('M-07: every control is at least 44 by 44', async ({ page }) => {
  test.skip(!hasMember(), 'needs the test member');
  await signIn(page);
  for (const path of SCREENS) {
    await page.goto(path);
    await expect(page.locator('h1, [aria-label="Story cards"]').first()).toBeVisible();
    await page.waitForLoadState('networkidle');
    await page.evaluate(() => document.querySelectorAll('details').forEach((d) => { d.open = true; }));
    expect(await small(page), path).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), path).toBeLessThanOrEqual(0);
  }
});

test('M-07: the chips choose on a tap and with the arrow keys, and Delete is well clear of Sign out', async ({ page }) => {
  test.skip(!hasMember(), 'needs the test member');
  await signIn(page);
  await page.goto('/grow/money/new');
  const type = page.getByRole('group', { name: 'Transaction type' });
  await type.getByText('Came in').click();
  await expect(type.getByRole('radio', { name: 'Came in' })).toBeChecked();
  await page.keyboard.press('ArrowRight');
  await expect(type.getByRole('radio', { name: 'Saved' })).toBeChecked();
  await expect(type.locator('label').filter({ hasText: 'Saved' })).toHaveCSS('outline-style', 'solid');

  await page.goto('/you/settings');
  const remove = (await page.getByRole('link', { name: 'Delete my account' }).boundingBox())!;
  const signOut = (await page.getByRole('button', { name: 'Sign out everywhere' }).boundingBox())!;
  expect(remove.y - (signOut.y + signOut.height)).toBeGreaterThanOrEqual(24);
});

// The leftovers a sweep of every sample page found (22 Dec): narrow words, and the goal's one-line box.
test('M-07: "Done", "Stop", the bag and the goal box are at least 44 by 44 too', async ({ page }) => {
  const FIND: Array<[string, string]> = [
    ['/dev/goals/new', 'button:text-is("Done")'], ['/dev/goals/new', 'textarea >> nth=0'],
    ['/dev/store', 'a[aria-label^="Bag"], a:text-is("Bag")'], ['/dev/you/space', 'button:text("Stop")'], ['/dev/you/platform', 'button:text("Pause")'],
  ];
  for (const [path, control] of FIND) {
    await page.goto(path);
    const box = (await page.locator(control).first().boundingBox())!;
    expect(Math.min(box.width, box.height), `${path} ${control}`).toBeGreaterThanOrEqual(43.5);
  }
});
