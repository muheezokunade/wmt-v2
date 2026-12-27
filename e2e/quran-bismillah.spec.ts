import { expect, test } from '@playwright/test';

// QURAN-TEXT-OUT (Reviewer, #830 27 Dec 15:28): the Qur'an page's basmalah comes from the Worker. Its line keeps Amiri's own
// height, so the row under it ("YOUR KHATM") stands in the same place empty (nothing remembered, the Worker not reached), with
// the text, and as it did on main with the written copy (54 px at 390, 73 px at 1280). The text here is a stand-in.
test.use({ serviceWorkers: 'block' });

for (const [width, mainHeight] of [[390, 54], [1280, 73]] as const) {
  test(`the basmalah's line holds its place at ${width}`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== '390', 'sets its own widths');
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(() => localStorage.setItem('wmt.look', 'dawn'));
    const measure = async () => {
      await page.goto('/dev/quran');
      const label = page.getByText(/^YOUR KHATM/).first();
      await expect(label).toBeVisible();
      await page.waitForTimeout(800);
      return page.evaluate(() => {
        const p = document.querySelector('p[lang="ar"][dir="rtl"]') as HTMLElement;
        const label = [...document.querySelectorAll('*')].find((e) => e.children.length === 0 && /^YOUR KHATM/.test(e.textContent ?? '')) as HTMLElement;
        return { line: Math.round(p.getBoundingClientRect().height), label: Math.round(label.getBoundingClientRect().top), text: p.textContent };
      });
    };
    const empty = await measure();
    await page.addInitScript(() => localStorage.setItem('wmt-reader-bismillah', 'stand-in basmalah'));
    const shown = await measure();
    expect(shown.text).toBe('stand-in basmalah');
    expect(empty.label).toBe(shown.label);
    expect(empty.line).toBe(shown.line);
    expect(Math.abs(shown.line - mainHeight), `main's line was ${mainHeight}px`).toBeLessThanOrEqual(1);
  });
}
