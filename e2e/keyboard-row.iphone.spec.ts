import { expect, test, type Page } from '@playwright/test';

/** KEYBOARD (Reviewer, #830 25 Dec): Muheez found the keyboard hid New post's row of tools. While the keyboard is up, that
 *  row (and a post's comment field) sits right on top of it, Post stays at the top, and a tap on a tool keeps the keyboard.
 *  WebKit can't open a real keyboard here, so this does what iOS does: visualViewport shrinks by the keyboard's height (and
 *  may scroll), and a grey block of that height is drawn where the keyboard would be. Heights are real ones: 336 px for an
 *  iPhone keyboard with its suggestion bar, 300 px for Gboard at 360 wide. */
test.skip(({ isMobile }) => !isMobile, 'iPhone only');

async function keyboardUp(page: Page, kb: number, top = 0) {
  await page.evaluate(([kb, top]) => {
    const vv = window.visualViewport!;
    const height = window.innerHeight - kb;
    Object.defineProperty(vv, 'height', { configurable: true, get: () => height });
    Object.defineProperty(vv, 'offsetTop', { configurable: true, get: () => top });
    vv.dispatchEvent(new Event('resize'));
    const block = document.createElement('div');
    block.id = 'drawn-keyboard';
    Object.assign(block.style, { position: 'fixed', insetInline: '0', bottom: '0', height: `${kb}px`, background: '#cfd2d8', zIndex: '99999' });
    document.body.append(block);
  }, [kb, top]);
  await page.waitForTimeout(150);
}
const box = (page: Page, sel: string) => page.locator(sel).first().evaluate((el) => el.getBoundingClientRect().toJSON() as DOMRect);

for (const [width, height, kb] of [[390, 664, 336], [360, 640, 300]] as const) {
  for (const text of ['100%', '200%']) {
    test(`New post at ${width}, text ${text}: the row sits on the keyboard and Post stays in sight`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto('/dev/community/new?kind=rant');
      await page.evaluate((t) => { document.documentElement.style.fontSize = t; }, text);
      const words = page.getByRole('textbox', { name: 'Your post' });
      await words.click();
      await words.fill('A made-up rant that goes on. '.repeat(40));
      await keyboardUp(page, kb);
      const row = await box(page, '[class*="dockRow"]');
      expect(row.bottom).toBeLessThanOrEqual(height - kb + 0.5);
      expect(row.top).toBeGreaterThan(0);
      const post = await page.locator('button[form="new-post"]').boundingBox();
      expect(post!.y).toBeGreaterThanOrEqual(0);
      expect(post!.y + post!.height).toBeLessThanOrEqual(row.top);
      // Long words scroll inside the box; the page itself doesn't.
      expect(await words.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
      expect(await page.evaluate(() => document.scrollingElement!.scrollHeight <= innerHeight + 1)).toBe(true);
      // A tap on Show my name keeps the keyboard: the words keep the focus.
      await page.getByRole('switch', { name: 'Show my name' }).click();
      await page.screenshot({ path: `test-results/screens/keyboard/new-post-${width}-${text === '100%' ? 'text-100' : 'text-200'}.png` });
      expect(await page.evaluate(() => document.activeElement?.id)).toBe('post-body');
      await expect(page.getByRole('switch', { name: 'Show my name' })).toHaveAttribute('aria-checked', 'true');
      // At 100% text, photo, voice, who sees it and the switch are one line.
      if (text === '100%') {
        const tops = await page.locator('[class*="dockRow"] > *, [class*="dockRow"] [class*="tool"]').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
        expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(8);
      }
    });
  }

  test(`New post at ${width}: with the page scrolled by the keyboard, the row still sits on it`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/dev/community/new?kind=rant');
    await page.getByRole('textbox', { name: 'Your post' }).click();
    await keyboardUp(page, kb, 120);
    const row = await box(page, '[class*="dockRow"]');
    expect(row.bottom).toBeLessThanOrEqual(120 + height - kb + 0.5);
    expect(row.top).toBeGreaterThanOrEqual(120);
  });

  test(`A post's comment field at ${width} sits on the keyboard with Send in sight`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/dev/community/rant');
    await page.getByRole('textbox', { name: 'Write a comment' }).click();
    await keyboardUp(page, kb);
    const send = await page.getByRole('button', { name: 'Send' }).boundingBox();
    expect(send!.y + send!.height).toBeLessThanOrEqual(height - kb + 0.5);
    expect(send!.y).toBeGreaterThan(height - kb - 120);
  });
}
