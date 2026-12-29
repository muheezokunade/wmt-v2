import { expect, test } from './helpers/test';

// #27, 23 Dec: on a laptop, a field reached with Tab could sit under New goal's pinned Save bar.
test('New goal: nothing reached with Tab is under the Save bar', async ({ page }) => {
  test.skip(test.info().project.name !== '390', 'sets its own sizes');
  for (const [width, height] of [[390, 844], [1024, 768], [1440, 900]] as const) {
    await page.setViewportSize({ width, height });
    await page.goto('/dev/goals/new');
    await expect(page.locator('[data-save-bar]')).toBeVisible();
    let stops = 0;
    for (let i = 0; i < 60; i++) {
      await page.keyboard.press('Tab');
      const at = await page.evaluate(() => {
        const el = document.activeElement; const bar = document.querySelector('[data-save-bar]')!;
        if (!el || el === document.body || bar.contains(el)) return null;
        return { what: el.getAttribute('aria-label') ?? el.id ?? el.tagName, under: el.getBoundingClientRect().bottom - bar.getBoundingClientRect().top };
      });
      if (!at) { if (stops) break; else continue; }
      stops++;
      expect(at.under, `${at.what} at ${width}`).toBeLessThanOrEqual(0);
    }
    expect(stops).toBeGreaterThan(5);
  }
});

// UX Auditor, #830, 23 Dec: with problems listed, the bar is taller, and at large text it covered the form.
for (const [width, height, text] of [[390, 844, 100], [360, 640, 100], [360, 640, 200], [1024, 768, 100], [1440, 900, 100]] as const) {
  test(`New goal after an empty Save, ${width}×${height} at ${text}%: the problems leave the form in view, and Tab stays above the bar`, async ({ page }) => {
    test.skip(test.info().project.name !== '390', 'sets its own sizes');
    await page.setViewportSize({ width, height });
    await page.goto('/dev/goals/new');
    await page.evaluate((t) => { document.documentElement.style.fontSize = `${t}%`; }, text);
    await page.getByRole('button', { name: 'Save goal' }).click();
    await expect(page.locator('[data-save-bar] li')).toHaveCount(3);
    await page.getByLabel('Action', { exact: true }).focus();
    const under = () => page.evaluate(() => {
      const el = document.activeElement; const bar = document.querySelector('[data-save-bar]')!;
      if (!el || el === document.body || bar.contains(el)) return null;
      return el.getBoundingClientRect().bottom - bar.getBoundingClientRect().top;
    });
    await expect.poll(under).toBeLessThanOrEqual(0);
    const bar = (await page.locator('[data-save-bar]').boundingBox())!;
    expect(bar.height, 'the bar').toBeLessThan(height * 0.45);
    await page.getByRole('button', { name: 'Back' }).focus();
    let stops = 0;
    for (let i = 0; i < 60; i++) {
      await page.keyboard.press('Tab');
      const by = await under();
      if (by === null) { if (stops) break; else continue; }
      stops++;
      expect(by, `stop ${stops}`).toBeLessThanOrEqual(0);
    }
    expect(stops).toBeGreaterThan(5);
  });
}

test('A long name with no spaces wraps on the goal pages, and nothing scrolls sideways', async ({ page }) => {
  test.skip(test.info().project.name !== '390', 'sets its own sizes');
  const long = 'Memorise'.repeat(15);
  // On the 1st, until noon, Plan is about last month, and the preview has no goals in it.
  await page.clock.setSystemTime(new Date('2027-01-14T10:00:00Z'));
  for (const [path, name] of [['/dev/goals', null], ['/dev/goals/plan', '[class*="planTitle"] > span:nth-child(2)'], ['/dev/goals/g1/change/a2', 'h2'], ['/dev/goals/g1/edit', null]] as const) {
    for (const width of [360, 390, 1024]) {
      await page.setViewportSize({ width, height: 740 });
      await page.goto(path);
      await expect(page.getByRole('heading').first()).toBeVisible();
      await page.waitForTimeout(300);
      if (name) await page.locator(name).first().evaluate((el, t) => { el.textContent = t; }, long);
      else await page.evaluate((t) => { for (const el of document.querySelectorAll('[class*="goalTitle"], [class*="actionName"], dd')) el.textContent = t; }, long);
      expect(await page.evaluate(() => { const m = document.querySelector('main') ?? document.documentElement; return Math.max(m.scrollWidth - m.clientWidth, document.documentElement.scrollWidth - innerWidth); }), `${path} at ${width}`).toBeLessThanOrEqual(0);
    }
  }
});
