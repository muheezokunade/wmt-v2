import { expect, test } from '@playwright/test';

/** FIRST-MINUTES (UX Auditor, 23 Dec): on a small phone the main button of joining is on the screen as each page opens. */
const STEPS: Array<[string, RegExp]> = [
  ['/dev/welcome/1', /^Continue$/], ['/dev/welcome/2', /^That’s me$/], ['/dev/welcome/3', /^(Continue|None of these)$/],
  ['/dev/welcome/4', /^Looks good$/], ['/dev/welcome/5', /^I commit/], ['/dev/welcome/6?ask', /^I agree/], ['/dev/welcome/6?none', /^Continue to the manifesto$/],
  ['/join/2027', /^Continue$/],
];

test('the main button is in view on a phone of 360 by 640, and nothing stays under it', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== '390', 'one small phone is enough');
  await page.setViewportSize({ width: 360, height: 640 });
  for (const look of ['plain', 'dawn', 'dusk']) {
    await page.addInitScript((l) => window.localStorage.setItem('wmt.look', l), look);
    for (const [path, name] of STEPS) {
      await page.goto(path);
      const button = page.getByRole('main').getByRole('button', { name });
      await expect(button, `${path} in ${look}`).toBeInViewport({ ratio: 1, timeout: 20_000 });
      // Scrolled to the end, what comes before the button has all come out from under it.
      const under = await button.evaluate((el) => {
        window.scrollTo(0, document.documentElement.scrollHeight);
        const go = el.closest('[class*="go"]');
        const before = go?.previousElementSibling?.previousElementSibling;
        return go && before ? Math.round(before.getBoundingClientRect().bottom - go.getBoundingClientRect().top) : 0;
      });
      expect(under, `${path} in ${look}: covered at the end`).toBeLessThanOrEqual(0);
    }
  }
});

test('a field reached with Tab on step 1 is clear of the button', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== '390', 'one small phone is enough');
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto('/dev/welcome/1');
  await page.getByLabel('What should we call you?').focus();
  for (let i = 0; i < 2; i += 1) {
    await page.keyboard.press('Tab');
    const clear = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement;
      const go = document.querySelector('[class*="_go_"]');
      return el !== document.body && Boolean(go) && el.getBoundingClientRect().bottom <= go!.getBoundingClientRect().top;
    });
    expect(clear, `Tab ${i + 1}`).toBe(true);
  }
});
