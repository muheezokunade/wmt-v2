import { expect, test } from '@playwright/test';

// #830 (24 Dec): the sheet that asks "Use 100 coins instead?" came up with its own "Use 100 coins" under the finger, so a
// double tap spent them, and nothing gives them back.
test('a double tap on "Use 100 coins instead" only asks', async ({ page }) => {
  await page.goto('/dev/looks/missed/note?coins');
  const ask = page.getByRole('button', { name: 'Use 100 coins instead' });
  await ask.click({ trial: true });
  // Where the sheet's own button comes up: open it once to see, and put the first button there.
  await ask.click();
  const spend = page.getByRole('dialog').getByRole('button', { name: 'Use 100 coins' });
  const at = (await spend.boundingBox())!;
  const y = at.y + at.height / 2;
  await page.keyboard.press('Escape');
  await ask.evaluate((button, top) => {
    document.body.style.paddingBottom = '100vh';
    const box = button.getBoundingClientRect();
    window.scrollBy({ top: box.y + box.height / 2 - top, behavior: 'instant' });
  }, y);
  await page.waitForTimeout(900);
  const box = (await ask.boundingBox())!;
  const x = Math.max(box.x, at.x) + 20;
  expect(Math.abs(box.y + box.height / 2 - y)).toBeLessThan(6);

  const answered: string[] = [];
  await page.exposeFunction('answered', (what: string) => { answered.push(what); });
  await page.evaluate(() => {
    // Heard after the guard, where the page's own handlers are.
    document.body.addEventListener('click', (e) => {
      void (window as unknown as { answered: (what: string) => void }).answered((e.target as Element).closest('button')?.textContent ?? 'elsewhere');
    }, true);
  });
  await page.mouse.click(x, y);
  await page.waitForTimeout(150);
  await page.mouse.click(x, y);
  await page.waitForTimeout(200);
  expect(answered).toEqual(['Use 100 coins instead']);
  await expect(page.getByRole('dialog', { name: 'Use 100 coins instead?' })).toBeVisible();

  // Read, then meant: it answers.
  await page.waitForTimeout(700);
  await page.mouse.click(x, y);
  await expect.poll(() => answered).toEqual(['Use 100 coins instead', 'Use 100 coins']);
});
