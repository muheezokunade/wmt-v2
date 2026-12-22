import { expect, test, type Page } from '@playwright/test';

const open = async (page: Page, look: string, path: string, theme?: string) => {
  await page.addInitScript(([l, t]) => { localStorage.setItem('wmt.look', l!); if (t) localStorage.setItem('wmt-reader-theme', t); }, [look, theme]);
  await page.goto(path);
  await expect(page.locator('[data-reading-paper] [data-line]').first()).toBeAttached();
};
const paper = (page: Page) => page.locator('[data-reading-paper]').first().evaluate((el) => {
  const light = (colour: string) => colour.match(/\d+/g)!.slice(0, 3).reduce((sum, part) => sum + Number(part), 0) / 3;
  return { page: light(getComputedStyle(el).backgroundColor), words: light(getComputedStyle(el).color) };
});

test('M-44: in Dusk the Mushaf is a dark page, unless they choose another', async ({ page }) => {
  // What everyone who opened the reader before has saved: it was never a choice.
  await open(page, 'dusk', '/dev/quran/read?page=604', 'light');
  test.skip(await page.locator('html').getAttribute('data-look') !== 'dusk', 'Looks are off here');
  expect((await paper(page)).page).toBeLessThan(60);
  expect((await paper(page)).words).toBeGreaterThan(200);
  const choose = async (name: string) => {
    await page.getByRole('button', { name: 'Reading settings' }).click();
    await page.getByRole('dialog').getByLabel('Theme', { exact: true }).selectOption({ label: name });
    await page.getByRole('button', { name: 'Done', exact: true }).click();
  };
  await choose('Light');
  expect((await paper(page)).page).toBe(255);
  expect(await page.evaluate(() => localStorage.getItem('wmt-reader-theme'))).toBe('paper');
  await choose('Match the app');
  expect((await paper(page)).page).toBeLessThan(60);
});

test('N-69: room beside the words and above the next surah; a way to a reciter; no Resume on its own page', async ({ page }) => {
  await open(page, 'dawn', '/dev/quran/read?page=604');
  await page.evaluate(() => document.fonts.ready);
  await expect.poll(() => page.evaluate(() => {
    const frame = document.querySelector('[data-reading-paper]')!.getBoundingClientRect(); // the gold line is 6px outside it
    const lines = [...document.querySelectorAll('[data-line]')];
    const side = Math.min(...lines.flatMap((line) => [...line.children].flatMap((word) => {
      const box = word.getBoundingClientRect();
      return [box.left - frame.left + 6, frame.right + 6 - box.right];
    })));
    const gaps = [...document.querySelectorAll('[data-line] + [data-kind="surah"]')]
      .map((banner) => banner.getBoundingClientRect().top - banner.previousElementSibling!.getBoundingClientRect().bottom);
    return side >= 12 && gaps.length === 2 && gaps.every((gap) => gap >= 8);
  })).toBe(true);
  await expect(page.getByText('Resume at page 604')).toHaveCount(0);
  await page.getByRole('button', { name: /^Choose a reciter/ }).click();
  await expect(page.getByRole('dialog', { name: 'Reading settings' })).toBeVisible();
  await page.goto('/dev/quran/read?page=1');
  await expect(page.getByRole('link', { name: 'Resume at page 604' })).toBeVisible();
});

test('N-70: the page buttons keep their arrows on a phone set to 200% text', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ['/dev/quran/read?page=604', '/dev/quran/memorise?page=1']) {
    await page.goto(path);
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    for (const name of ['Next page', 'Previous page']) {
      const button = page.getByRole('button', { name });
      expect((await button.locator('svg').boundingBox())!.width).toBeGreaterThanOrEqual(18);
      expect(await button.evaluate((el) => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth)).toBe(true);
    }
  }
});
