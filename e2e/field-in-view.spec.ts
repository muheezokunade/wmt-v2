import { expect, test, type Page } from '@playwright/test';

// FIELD-IN-VIEW (Reviewer, #830, 24 Dec): on a short screen, a field reached with Tab or Shift+Tab is never under the header
// or a pinned bar (Save, Send, the close's foot), and a line typed at the end of a box stays above the bar. Sample pages, no
// sign-in. A box taller than the space counts as in view when its start is.
const PAGES = ['/dev/goals/new', '/dev/goals/g1/edit', '/dev/goals/g1/change/a1', '/dev/today/close', '/dev/community/new', '/dev/you/space'];

/** Where the field that has the focus is hidden, if it is: under what's pinned at the top, or at the foot. */
const hidden = (page: Page) => page.evaluate(() => {
  const el = document.activeElement;
  if (!el || el === document.body || !el.matches('input, textarea, select, button, a[href], [tabindex]')) return '';
  const r = el.getBoundingClientRect();
  const bars = [...document.querySelectorAll<HTMLElement>('body *')].filter((x) => {
    const p = getComputedStyle(x).position;
    return (p === 'sticky' || p === 'fixed') && x.offsetHeight > 0 && !x.contains(el) && x.getBoundingClientRect().width > innerWidth / 3;
  }).map((x) => x.getBoundingClientRect());
  const top = Math.max(0, ...bars.filter((c) => c.top <= 1 && c.bottom < innerHeight / 2).map((c) => c.bottom));
  const bottom = Math.min(innerHeight, ...bars.filter((c) => c.bottom >= innerHeight - 1 && c.top > innerHeight / 2).map((c) => c.top));
  const tall = r.height > bottom - top - 16;
  const name = `${el.tagName.toLowerCase()} ${el.id || el.getAttribute('aria-label') || (el.textContent ?? '').trim().slice(0, 20)}`;
  return r.top < top - 1 ? `under the top: ${name}` : !tall && r.bottom > bottom + 1 ? `under the foot: ${name}` : '';
});

for (const [width, height] of [[390, 500], [640, 360]] as const) {
  for (const path of PAGES) {
    test(`FIELD-IN-VIEW at ${width} × ${height}: ${path}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      const found = new Set<string>();
      for (const key of ['Tab', 'Shift+Tab']) {
        for (let i = 0; i < 40; i++) {
          await page.keyboard.press(key);
          await page.waitForTimeout(60);
          const where = await hidden(page);
          if (where) found.add(`${key}: ${where}`);
        }
      }
      for (const id of await page.locator('textarea[id]').evaluateAll((all) => all.map((t) => t.id))) {
        await page.locator(`#${id}`).focus();
        await page.keyboard.press('End');
        for (let i = 0; i < 8; i++) { await page.keyboard.type('A line typed here '); await page.keyboard.press('Shift+Enter'); }
        await page.waitForTimeout(120);
        const where = await hidden(page);
        if (where) found.add(`typing: ${where}`);
      }
      expect([...found]).toEqual([]);
    });
  }
}
