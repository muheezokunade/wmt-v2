import { expect, test } from '@playwright/test';

// Live test, 4 Dec: on Muheez's iPhone the Qur'an tab scrolled sideways once "Pages read today"
// was open. iPhone Safari zooms into any field under 16px when it gets focus, so on a touch
// screen every field is at least 16px (src/styles/base.css). Runs in WebKit as an iPhone 13.
const screens: { path: string; open?: string }[] = [
  { path: '/dev/quran', open: 'Log pages read elsewhere' },
  { path: '/dev/today/close' },
  // Live bug (6 Dec): with a voice-note entry and real-world long content, in voice mode.
  { path: '/dev/today/close?long', open: 'Record 60 seconds' },
  { path: '/dev/money' },
  { path: '/dev/learn' },
];

// Only on the iPhone: the 16px floor is for touch screens, so a desktop width keeps its 15px fields.
test.skip(({ isMobile }) => !isMobile, 'iPhone only');

for (const { path, open } of screens) {
  test(`fields on ${path} are big enough not to zoom, and nothing is wider than the screen`, async ({ page }) => {
    await page.goto(path);
    if (open) await page.getByRole('button', { name: open }).or(page.getByRole('radio', { name: open })).click();
    await page.waitForLoadState('networkidle');
    const small = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('input, select, textarea')]
        .filter((el) => !['checkbox', 'radio', 'range', 'color', 'file', 'hidden'].includes((el as HTMLInputElement).type))
        .filter((el) => el.getClientRects().length > 0)
        .map((el) => ({ name: el.getAttribute('name') ?? el.id, size: parseFloat(getComputedStyle(el).fontSize) }))
        .filter((f) => f.size < 16),
    );
    expect(small).toEqual([]);
    if (open) {
      await page.locator('input:visible').first().focus();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}
