import { expect, test, type Page } from './helpers/test';

/**
 * COACH-BUTTON (Reviewer, 28 Dec): ticking is the one thing nobody may ever miss, so the coach's button never rests over a
 * tick or a small button, wherever the page stops: at 320 px, at the usual widths, and with text at 200%. It has one corner
 * on each page, and its words show only where they cover nothing. On the iPhone's own engine too. Sample data only.
 */
const BUTTON = '[data-coach-button]';

/** A phone's own size: once on a phone and once on the iPhone's engine is enough. */
const phonesOnly = (size: string) => test.skip(size !== '' && size !== 'as it is' && ['820', '1440'].includes(test.info().project.name), 'a phone’s size');

/** A place the page can stop at: the button has come to rest again. */
const stopAt = async (page: Page, y: number) => {
  await page.evaluate((top) => window.scrollTo({ top, behavior: 'instant' }), y);
  await page.waitForTimeout(500);
};
/** What the button is on that it mustn't be: a small button, a tick's end of its row, and with its words beside it, anything. */
const covered = (page: Page) => page.evaluate((selector) => {
  const button = document.querySelector<HTMLElement>(selector)!;
  if (button.hidden || Number(getComputedStyle(button).opacity) < 1) return [];
  const main = document.getElementById('main')!;
  const a = button.getBoundingClientRect();
  return [...main.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea, summary, label')].filter((el) => {
    if (!el.checkVisibility()) return false;   // folded away
    const r = el.getBoundingClientRect();
    const row = r.width >= main.clientWidth * 0.6 && button.dataset.plain !== undefined;
    if (row && !el.matches('[role="checkbox"], [role="switch"], [role="radio"], input, label')) return false;
    const left = row ? r.right - 64 : r.left;
    return r.width > 0 && a.left < r.right && a.right > left && a.top < r.bottom && a.bottom > r.top;
  }).map((el) => (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40));
}, BUTTON);

const open = async (page: Page, path: string, small: boolean, big: boolean, short = false) => {
  if (small) await page.setViewportSize({ width: 320, height: 640 });
  if (short) await page.setViewportSize({ width: 390, height: 664 });
  await page.goto(path);
  if (big) await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  await expect(page.locator(BUTTON)).toBeVisible();
};

for (const [where, path] of [['Today', '/dev/today?moved&at=12:00&coach=chat'], ['Today with the prayers apart', '/dev/today?apart&moved&at=12:00&coach=chat'], ['Today with the prayers done and folded', '/dev/today?apart&prayers=5&moved&at=12:00&coach=chat'], ['Community', '/dev/community?coach=chat'], ['Qur’an', '/dev/looks/grow/quran?coach=chat']] as const) {
  for (const size of ['as it is', 'at 320 px', 'on a short iPhone', 'with text at 200%'] as const) {
    test(`${where}, ${size}: nothing they’d tap is under the coach’s button`, async ({ page }) => {
      phonesOnly(size);
      test.setTimeout(90_000);
      await open(page, path, size === 'at 320 px', size === 'with text at 200%', size === 'on a short iPhone');
      if (where.endsWith('folded')) await expect(page.getByRole('button', { name: '5 prayers done' })).toBeVisible();
      if (where === 'Today') await page.getByRole('button', { name: /^\d+ done/ }).click();   // all 13 in the list
      await page.waitForTimeout(700);
      const end = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
      const step = Math.max(61, Math.ceil(end / 16));
      let seen = 0;
      const places = new Set<string>();
      for (let y = 0; ; y = Math.min(end, y + step)) {
        await stopAt(page, y);
        expect(await covered(page), `stopped at ${y} of ${end}`).toEqual([]);
        const at = await page.locator(BUTTON).evaluate((el) => {
          const box = el.getBoundingClientRect();
          return { there: getComputedStyle(el).opacity === '1', edge: Math.round(el.dataset.side === 'left' ? box.left : window.innerWidth - box.right), side: el.dataset.side, lift: parseFloat(el.style.getPropertyValue('--lift')) };
        });
        if (at.there) { seen += 1; places.add(`${at.side} ${at.edge}`); expect(at.lift, 'twice its own height at most').toBeLessThanOrEqual(120); }
        if (y >= end) break;
      }
      expect(seen, 'and it’s there to tap').toBeGreaterThan(0);
      expect(places.size, 'one corner for the page').toBe(1);
      expect([...places][0]).toContain(where.startsWith('Today') ? 'left' : 'right');
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    });
  }
}

for (const [day, path] of [['Today', '/dev/today?moved&at=12:00&coach=chat'], ['Today with the prayers apart', '/dev/today?apart&moved&at=12:00&coach=chat']] as const) for (const size of ['', ', at 320 px', ', on a short iPhone']) {
  test(`every circle on ${day} ticks its own action with the coach’s button there${size}`, async ({ page }) => {
    phonesOnly(size);
    test.setTimeout(120_000);
    await open(page, path, size === ', at 320 px', false, size === ', on a short iPhone');
    const undone = page.getByRole('checkbox', { checked: false });
    const names = await undone.evaluateAll((all) => all.map((el) => el.getAttribute('aria-label')!));
    expect(names.length).toBeGreaterThan(9);
    for (const [i, name] of names.entries()) {
      const row = page.getByRole('checkbox', { name, exact: true });
      // Each one just above the tab bar, or as low as the page goes: where the button stands.
      const tall = await page.evaluate(() => document.querySelector('[data-tab-bar]')?.getBoundingClientRect().height ?? 0);
      const y = await row.evaluate((el, bar) => window.scrollY + el.getBoundingClientRect().bottom - (window.innerHeight - bar - 30), tall);
      await stopAt(page, Math.max(0, y));
      // A prayer apart is a tile, all of it to tap. In a row it's the whole 44 px round the circle.
      const whole = (await row.boundingBox())!;
      const tile = whole.width < 120;
      const circle = tile ? whole : (await row.locator('span').last().boundingBox())!;
      const at = { x: circle.x + circle.width / 2, y: circle.y + circle.height / 2 };
      const [w, h] = tile ? [whole.width / 2 - 3, whole.height / 2 - 3] : [21, 21];
      for (const [dx, dy] of [[0, 0], [-w, 0], [0, -h], [0, h], [w, 0]] as const) {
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

test('turned off in Settings it’s gone from Today and Goals, where the coach still opens; on again, it’s back', async ({ page }) => {
  test.setTimeout(90_000);
  const settings = async () => { await page.goto('/dev/you/settings?coach=chat'); return page.getByRole('switch', { name: 'Show the coach button' }); };
  const pages = [['/dev/today?moved&at=12:00&coach=chat', 'main'], ['/dev/goals?coach=chat', 'main']] as const;
  let toggle = await settings();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator(BUTTON)).toHaveCount(1);
  await toggle.click();
  await expect(page.locator(BUTTON)).toHaveCount(0);
  await expect(toggle).toBeEnabled();
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  for (const [path, there] of pages) {
    await page.goto(path);
    await expect(page.locator(there).first()).toBeVisible();
    await page.waitForTimeout(1500);
    await expect(page.locator(BUTTON), path).toHaveCount(0);
  }
  await page.locator('main').getByRole('button', { name: /Plan with me|Carry on with the coach/ }).first().click();
  await expect(page.getByRole('dialog', { name: 'Plan with me' })).toBeVisible();
  toggle = await settings();
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await expect(toggle).toBeEnabled();
  for (const [path] of pages) { await page.goto(path); await expect(page.locator(BUTTON), path).toBeVisible(); }
});
