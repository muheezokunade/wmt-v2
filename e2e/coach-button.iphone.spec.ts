import { expect, test, type Page } from './helpers/test';

/**
 * COACH-BUTTON (Reviewer, 28 Dec): ticking is the one thing nobody may ever miss, so the coach's button never rests over a
 * tick, a row's end, or a small button, wherever the page stops: at 320 px, at the usual widths, and with text at 200%.
 * On the iPhone's own engine too. Sample data only.
 */
const BUTTON = '[data-coach-button]';

/** A place the page can stop at: the button has come to rest again. */
const stopAt = async (page: Page, y: number) => {
  await page.evaluate((top) => window.scrollTo({ top, behavior: 'instant' }), y);
  await page.waitForTimeout(500);
};
/** What a finger may be aiming for that has the button on it. A wide row's tick or arrow is at its end; the rest is words. */
const covered = (page: Page) => page.evaluate((selector) => {
  const button = document.querySelector<HTMLElement>(selector)!;
  if (button.hidden || Number(getComputedStyle(button).opacity) < 1) return [];
  const main = document.getElementById('main')!;
  const a = button.getBoundingClientRect();
  return [...main.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea, summary, label')].filter((el) => {
    if (!el.checkVisibility()) return false;   // folded away
    const r = el.getBoundingClientRect();
    const left = r.width >= main.clientWidth * 0.6 ? r.right - 64 : r.left;
    return r.width > 0 && a.left < r.right && a.right > left && a.top < r.bottom && a.bottom > r.top;
  }).map((el) => (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40));
}, BUTTON);

const open = async (page: Page, path: string, small: boolean, big: boolean) => {
  if (small) await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(path);
  if (big) await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  await expect(page.locator(BUTTON)).toBeVisible();
};

for (const [where, path] of [['Today', '/dev/today?moved&at=12:00&coach=chat'], ['Community', '/dev/community?coach=chat'], ['Qur’an', '/dev/looks/grow/quran?coach=chat']] as const) {
  for (const size of ['as it is', 'at 320 px', 'with text at 200%'] as const) {
    test(`${where}, ${size}: nothing they’d tap is under the coach’s button`, async ({ page }) => {
      test.setTimeout(90_000);
      await open(page, path, size === 'at 320 px', size === 'with text at 200%');
      if (where === 'Today') await page.getByRole('button', { name: /^\d+ done/ }).click();   // all 13 in the list
      await page.waitForTimeout(700);
      const end = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
      const step = Math.max(61, Math.ceil(end / 16));
      let seen = 0;
      for (let y = 0; ; y = Math.min(end, y + step)) {
        await stopAt(page, y);
        expect(await covered(page), `stopped at ${y} of ${end}`).toEqual([]);
        if (await page.locator(BUTTON).evaluate((el) => getComputedStyle(el).opacity === '1')) seen += 1;
        if (y >= end) break;
      }
      expect(seen, 'and it’s there to tap').toBeGreaterThan(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    });
  }
}

for (const small of [false, true]) {
  test(`every circle on Today ticks its own action with the coach’s button there${small ? ', at 320 px' : ''}`, async ({ page }) => {
    test.setTimeout(120_000);
    await open(page, '/dev/today?moved&at=12:00&coach=chat', small, false);
    const undone = page.getByRole('checkbox', { checked: false });
    const names = await undone.evaluateAll((all) => all.map((el) => el.getAttribute('aria-label')!));
    expect(names.length).toBeGreaterThan(9);
    for (const [i, name] of names.entries()) {
      const row = page.getByRole('checkbox', { name, exact: true });
      // Each one just above the tab bar, or as low as the page goes: where the button stands.
      const tall = await page.evaluate(() => document.querySelector('[data-tab-bar]')?.getBoundingClientRect().height ?? 0);
      const y = await row.evaluate((el, bar) => window.scrollY + el.getBoundingClientRect().bottom - (window.innerHeight - bar - 30), tall);
      await stopAt(page, Math.max(0, y));
      const circle = (await row.locator('span').last().boundingBox())!;
      const at = { x: circle.x + circle.width / 2, y: circle.y + circle.height / 2 };
      // The whole 44 px round the circle is the row's own.
      for (const [dx, dy] of [[0, 0], [-21, 0], [0, -21], [0, 21], [21, 0]]) {
        const own = await row.evaluate((el, [px, py]) => { const hit = document.elementFromPoint(px, py); return !hit?.closest('[data-coach-button]') && !!el; }, [at.x + dx, at.y + dy]);
        expect(own, `${name}: ${dx}, ${dy} from its circle`).toBe(true);
      }
      await page.mouse.click(at.x, at.y);
      await expect(page.getByRole('dialog')).toContainText(`Did you complete ${name.split(',')[0]}`);
      await page.waitForTimeout(450);
      await page.getByRole('button', { name: 'Yes, Alhamdulillah' }).click();
      await expect(undone).toHaveCount(names.length - i - 1);
      await page.waitForTimeout(450);
    }
  });
}
