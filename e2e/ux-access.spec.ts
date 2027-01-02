import { expect, test, type Page } from './helpers/test';
import { hasMember, signIn } from './support';

// UX-SYSTEM (UX audit, 22 Dec): M-08, keyboard focus you can see and a way past the header; M-09, nothing off the side
// on a 320px phone or at 200% text. The Community feed and composer are COMMUNITY-MOCKUP's (#636).
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
const doubleText = (page: Page) => page.addInitScript(() => {
  document.addEventListener('DOMContentLoaded', () => document.documentElement.style.setProperty('font-size', '200%', 'important'));
});
const only390 = () => test.skip(test.info().project.name !== '390', 'the same at every width, or sets its own');

test('M-08: "Skip to content" is the first stop, and goes to the heading', async ({ page }) => {
  for (const path of ['/about', '/signin']) {
    await page.goto(path);
    await expect(page.locator('h1').first()).toBeVisible();
    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: 'Skip to content' });
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Enter');
    await expect(page.locator('h1').first()).toBeFocused();
    await expect(skip).not.toBeInViewport();
    expect(new URL(page.url()).hash).toBe('');
  }
});

test('M-08: every field shows the same ring, and a sheet takes the focus', async ({ page }) => {
  only390();
  test.skip(!hasMember(), 'needs the test member');
  await signIn(page);
  for (const [path, field] of [['/goals/new', '#goal-title'], ['/goals/new', '#goal-why'], ['/grow/money/new', 'input[type="date"]']] as const) {
    await page.goto(path);
    // GOAL-STEPS: why it matters is asked for once they want to say it.
    if (field === '#goal-why') await page.getByRole('button', { name: 'Add why it matters' }).click();
    await page.locator(field).focus();
    await expect(page.locator(field), `${path} ${field}`).toHaveCSS('outline-style', 'solid');
    await expect(page.locator(field)).toHaveCSS('outline-width', '2px');
  }
  await page.goto('/you/settings');
  const open = page.getByRole('button', { name: 'Report a problem' });
  await open.click();
  await expect(page.getByRole('heading', { name: 'Report a problem' })).toBeFocused();
  const about = page.getByRole('button', { name: 'About What happened?' });
  await page.keyboard.press('Tab');
  await expect(about).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('textbox', { name: 'What happened?' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(about).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(open).toBeFocused();
});

test('M-09: the tab bar fits a 320px phone and 200% text, each label on one line', async ({ page }) => {
  only390();
  test.skip(!hasMember(), 'needs the test member');
  await signIn(page);
  for (const [width, large] of [[320, false], [390, true], [320, true]] as const) {
    await page.setViewportSize({ width, height: 844 });
    if (large) await doubleText(page);
    await page.goto('/you');
    const tabs = page.getByRole('navigation', { name: 'Main' }).getByRole('link');
    await expect(tabs).toHaveCount(5);
    const name = `${width}px${large ? ' at 200% text' : ''}`;
    expect(await sideways(page), name).toBeLessThanOrEqual(0);
    for (const tab of await tabs.all()) {
      const { lines, width: wide, right } = await tab.evaluate((el) => {
        const text = document.createRange();
        text.selectNodeContents(el);
        const box = el.getBoundingClientRect();
        return { lines: text.getClientRects().length, width: box.width, right: box.right };
      });
      expect(lines, name).toBe(1);
      expect(wide, name).toBeGreaterThanOrEqual(44);
      expect(right, name).toBeLessThanOrEqual(width);
    }
  }
});

test('M-09: at 200% text the website header stays on the screen', async ({ page }) => {
  only390();
  await doubleText(page);
  for (const path of ['/', '/join/2027', '/how-it-works', '/rules']) {
    await page.goto(path);
    await expect(page.getByRole('button', { name: 'Menu' }), path).toBeInViewport({ ratio: 1 });
    expect(await sideways(page), path).toBeLessThanOrEqual(0);
  }
});
