import { expect, test } from '@playwright/test';

// UX Auditor, 23 Dec: with the phone's text at 200%, "Evening muhasabah" broke inside the word. The time goes above the name.
test('Today at 200% text: no action’s name breaks inside a word, and nothing goes sideways', async ({ page }) => {
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/dev/today');
    await expect(page.getByText('Evening muhasabah').first()).toBeVisible();
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    const broken = () => page.evaluate(() => {
      const out: string[] = [];
      for (const name of document.querySelectorAll('[class*="taskTitle"], [class*="planTitle"]')) {
        const walk = document.createTreeWalker(name, NodeFilter.SHOW_TEXT);
        for (let node = walk.nextNode(); node; node = walk.nextNode()) {
          for (const word of (node.textContent ?? '').matchAll(/\S+/g)) {
            const range = document.createRange();
            range.setStart(node, word.index);
            range.setEnd(node, word.index + word[0].length);
            if (new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size > 1) out.push(word[0]);
          }
        }
      }
      return out;
    });
    await expect.poll(broken, { message: `at ${width}` }).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
});
