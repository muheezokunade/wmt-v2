import { expect, test, type Page } from '@playwright/test';
import { asMembersSeeIt, EVERY_CLUSTER, fontsThatDrew, readerWithout, wordsInAnotherFont } from './helpers/quran-letters';

// #27, 17 Dec: on page 604, a word with the Qur'an's sukun (U+06E1) lost its last letter. The text was right; the machine's own Arabic font had drawn it, and has no shape
// for a letter with the Qur'an's sukun. No font of the machine's may ever draw the Qur'an, whatever happens to the network.
const WORDS = '[data-line] [data-key]';
const machineFonts = async (page: Page, selector: string) => (await fontsThatDrew(page, selector)).filter((f) => !f.own);

for (const how of ['refused', 'slow'] as const) {
  test(`every word of page 604 is drawn whole with Quran Foundation's fonts ${how}`, async ({ page }, info) => {
    await readerWithout(page, how);
    // Page 604 has 73 words and ayah numbers. The widest layout shows the facing page beside it.
    await expect.poll(() => page.locator(WORDS).count()).toBeGreaterThanOrEqual(73);
    if (how === 'refused') expect(await wordsInAnotherFont(page, WORDS)).toEqual([]);
    await expect.poll(() => machineFonts(page, WORDS)).toEqual([]);
    expect(await machineFonts(page, '[data-kind="bismillah"], [data-kind="surah"]')).toEqual([]);
    // Not while they hang: a screenshot waits for every font.
    if (how === 'refused') await page.screenshot({ path: `test-results/screens/${info.project.name}/quran-604-fonts-refused.png`, fullPage: true });
  });
}

test('the same verse by verse, in the ayah’s sheet, in Memorise and while opening', async ({ page }) => {
  await readerWithout(page, 'refused');
  await page.getByRole('button', { name: 'Reading settings' }).click();
  const settings = page.getByRole('dialog', { name: 'Reading settings' });
  await settings.getByRole('radio', { name: 'Verse by verse' }).click();
  await page.keyboard.press('Escape');
  const ayat = page.getByRole('list', { name: 'Page 604 ayat' }).locator('p[lang="ar"]');
  await expect(ayat.first()).toBeVisible();
  await asMembersSeeIt(page);
  expect(await machineFonts(page, 'li p[lang="ar"]')).toEqual([]);
  await page.goto('/dev/quran/share?ayah=112:1');
  await expect(page.locator('[lang="ar"]').first()).toBeVisible();
  expect(await machineFonts(page, '[lang="ar"]')).toEqual([]);
  await page.goto('/dev/quran/memorise?page=604');
  await page.getByRole('button', { name: /^Reveal .+, ayah/ }).first().click();
  await expect(page.locator('li [lang="ar"]').first()).toBeVisible();
  expect(await machineFonts(page, 'li [lang="ar"]')).toEqual([]);
});

test('the font that stands in can draw every letter, mark and sign of the Hafs text', async ({ page }) => {
  await readerWithout(page, 'refused');
  await page.evaluate((clusters) => {
    const box = document.createElement('div');
    box.id = 'clusters';
    box.style.fontFamily = "'Amiri'";
    for (const text of clusters) { const span = document.createElement('span'); span.textContent = text; box.append(span, ' '); }
    document.body.append(box);
  }, EVERY_CLUSTER);
  await page.evaluate(() => document.fonts.ready);
  for (const { own, family, text } of await fontsThatDrew(page, '#clusters span')) expect(own, `${family} drew ${text}`).toBe(true);
});

// The Hafs text font, the one that draws the Qur'an as letters. (A page's own glyph font draws each word as one picture, and shows
// only for members once it has loaded; this preview never uses it.)
test('with Quran Foundation’s own Hafs font, page 604 is whole too', async ({ page }, info) => {
  await page.goto('/dev/quran/read?page=604');
  await expect(page.locator(WORDS).first()).toBeVisible();
  const came = await page.evaluate(() => Promise.race([
    document.fonts.load("28px 'Quran Foundation Hafs'", '\u0628\u06e1').then((f) => f.length > 0, () => false),
    new Promise<boolean>((done) => { setTimeout(() => done(false), 20_000); }),
  ]));
  test.skip(!came, 'Quran Foundation’s font host can’t be reached from here');
  await asMembersSeeIt(page);
  await page.evaluate(() => document.fonts.ready);
  const printed = await fontsThatDrew(page, WORDS);
  await info.attach('fonts on the printed page', { body: JSON.stringify(printed, null, 1), contentType: 'application/json' });
  expect(printed.filter((f) => !f.own)).toEqual([]);
  expect(printed.map((f) => f.family), 'and the font that stands in isn’t needed').not.toContain('Amiri Quran');
  const size = page.viewportSize()!;   // the lines are fitted to the width again when it changes
  await page.setViewportSize({ ...size, width: size.width - 2 });
  await page.screenshot({ path: `test-results/screens/${info.project.name}/quran-604-own-fonts.png`, fullPage: true });
  // And every letter, mark and sign of the whole text.
  await page.evaluate((clusters) => {
    const box = document.createElement('div');
    box.id = 'clusters';
    box.style.fontFamily = "'Quran Foundation Hafs'";
    for (const text of clusters) { const span = document.createElement('span'); span.textContent = text; box.append(span, ' '); }
    document.body.append(box);
  }, EVERY_CLUSTER);
  await page.evaluate(() => document.fonts.ready);
  const hafs = await fontsThatDrew(page, '#clusters span');
  await info.attach('fonts for every letter', { body: JSON.stringify(hafs, null, 1), contentType: 'application/json' });
  expect(hafs.filter((f) => !f.own)).toEqual([]);
});
