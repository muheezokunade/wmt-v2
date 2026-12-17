import { expect, test } from '@playwright/test';
import { readerWithout, wordsInAnotherFont } from './helpers/quran-letters';

// Safari's engine doesn't say which font drew a word, so each word's width is compared with the font that should have.
test('page 604 is drawn by our own font on an iPhone when Quran Foundation’s can’t be reached', async ({ page }, info) => {
  test.skip(info.project.name !== 'iphone');
  await readerWithout(page, 'refused');
  expect(await wordsInAnotherFont(page, '[data-line] [data-key]')).toEqual([]);
  // The check can tell: the phone's own font gives other widths.
  expect((await wordsInAnotherFont(page, '[data-line] [data-key]', 'serif')).length).toBeGreaterThan(20);
  await page.screenshot({ path: 'test-results/screens/iphone/quran-604-fonts-refused.png', fullPage: true });
});
