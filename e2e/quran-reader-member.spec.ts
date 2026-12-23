import { expect, test, type Page } from '@playwright/test';
import { canTick as tickable, hasMember, showDone, signIn, watch } from './support';
import { installReaderSamples } from './local/reader';

// G-15 and G-16 acceptance on a PR preview, signed in as the staging e2e member (not /dev).
// Once, at 390; one file runs its tests in order in one worker. Both change the member's own Qur'an progress,
// reader settings and translation language, which the three widths would otherwise race on.

const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const READING_ACTION = /Read 2 pages of Qur/;

/** The current khatm page and this month's pages, as Grow → Qur'an shows them. */
async function progress(page: Page) {
  await page.goto('/grow/quran');
  const hero = page.getByRole('region', { name: /^YOUR KHATM · JUZ \d+ OF 30$/ });
  await expect(hero).toBeVisible();
  const text = (await hero.innerText()).replace(/YOUR KHATM · JUZ \d+ OF 30/i, '');
  const month = page.getByText(/^(Surah .+ · )?\d+ of \d+ pages this month$/);
  return { page: Number(text.match(/\d+/)?.[0]), month: Number((await month.innerText()).match(/(\d+) of \d+ pages this month$/)?.[1]) };
}

/** Moves the starting page so the khatm's current page is `target` (the pages logged stay). */
async function startAt(page: Page, target: number) {
  const now = await progress(page);
  await page.getByRole('button', { name: /^Goals/ }).click();
  const field = page.getByLabel('Starting page', { exact: true });
  const start = Number(await field.inputValue());
  const next = 1 + ((((start - 1 + target - now.page) % 604) + 604) % 604);
  await field.fill(String(next));
  const save = page.getByRole('button', { name: 'Save goals' });
  await save.click();
  // Wait for the save itself: leaving the page at once would cancel it (first run of #252).
  const form = page.locator('form').filter({ has: save });
  await expect(form.getByRole('status').filter({ hasText: 'Saved.' }).or(form.getByRole('alert'))).toBeVisible();
  await expect(form.getByRole('alert')).toHaveCount(0);
  expect((await progress(page)).page).toBe(target);
}

/** Leaves the reading action unticked on Today. Returns false when the day has locked. */
async function untickReading(page: Page): Promise<boolean> {
  await page.goto('/today');
  const action = page.getByRole('checkbox', { name: READING_ACTION });
  if (!(await tickable(page, action))) return false;
  if ((await action.getAttribute('aria-checked')) === 'true') {
    await action.click();
    await page.getByRole('dialog').getByRole('button', { name: 'Yes, uncheck it' }).click();
    await expect(action).toHaveAttribute('aria-checked', 'false');
    await expect.poll(() => page.evaluate(() => window.localStorage.getItem('wmt.pending-ticks.v1'))).toBeNull();
  }
  return true;
}

async function openSettings(page: Page) {
  await page.getByRole('button', { name: 'Reading settings' }).click();
  const settings = page.getByRole('dialog', { name: 'Reading settings' });
  await expect(settings).toBeVisible();
  return settings;
}

test.describe('Qur’an reader as a member (G-15, G-16)', () => {
  test.skip(!hasMember(), 'No staging test member (e2e/setup-member.mjs has not run)');
  test.beforeEach(async ({ page, baseURL }) => {
    if (baseURL === 'http://127.0.0.1:8788') await installReaderSamples(page);
  });

  test('G-15: pages 11 to 13 log 3 pages and tick the reading action, in both modes; settings are kept', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== '390', 'runs once: it changes the member’s Qur’an progress');
    test.setTimeout(240_000);
    const seen = watch(page);
    await signIn(page);

    for (const mode of ['mushaf', 'verse'] as const) {
      await startAt(page, 11);
      const before = await progress(page);
      const canTick = await untickReading(page);
      if (!canTick) testInfo.annotations.push({ type: 'note', description: `${mode}: the day has locked (after 11pm Lagos), so the tick wasn’t checked` });

      await page.goto('/grow/quran/read?track=1');
      await expect(page.getByText(/ · Juz 1 · Page 11$/)).toBeVisible();
      const settings = await openSettings(page);
      if (mode === 'mushaf') {
        await settings.getByRole('radio', { name: 'Page by page' }).click();
      } else {
        await settings.getByRole('radio', { name: 'Verse by verse' }).click();
        await settings.getByLabel('Arabic text size', { exact: true }).selectOption('4');
        await settings.getByLabel('Arabic script', { exact: true }).selectOption('indopak');
      }
      const link = settings.getByLabel('Count this toward a daily action', { exact: true });
      await expect(link.locator('option', { hasText: READING_ACTION })).toHaveCount(1);
      await link.selectOption({ label: (await link.locator('option', { hasText: READING_ACTION }).innerText()).trim() });
      await expect(link).toBeEnabled();
      await settings.getByRole('button', { name: 'Done', exact: true }).click();

      if (mode === 'mushaf') {
        await expect(page.getByRole('region', { name: 'Mushaf page 11' })).toBeVisible();
        await page.getByRole('button', { name: 'Next page' }).click();
        await expect(page.getByRole('region', { name: 'Mushaf page 12' })).toBeVisible();
        await page.getByRole('button', { name: 'Next page' }).click();
        await expect(page.getByRole('region', { name: 'Mushaf page 13' })).toBeVisible();
      } else {
        await expect(page.getByRole('list', { name: 'Page 11 ayat' })).toBeVisible();
        await page.getByRole('button', { name: 'Continue to next page' }).click();
        await expect(page.getByRole('list', { name: 'Page 12 ayat' })).toBeVisible();
        await page.getByRole('button', { name: 'Continue to next page' }).click();
        await expect(page.getByRole('list', { name: 'Page 13 ayat' })).toBeVisible();
      }
      expect(await fits(page)).toBe(true);
      await page.getByRole('button', { name: 'Done reading · log 3 pages' }).click();
      await expect(page.getByRole('status').filter({ hasText: 'Reading saved.' })).toBeVisible();
      expect(await fits(page)).toBe(true);

      const after = await progress(page);
      expect(after.page, `${mode}: the khatm moves on 3 pages`).toBe(14);
      expect(after.month, `${mode}: this month's pages go up by 3`).toBe(before.month + 3);
      await page.screenshot({ path: `test-results/screens/390/reading-goal-${mode}.png` });
      if (canTick) {
        await page.goto('/today');
        await showDone(page);
        await expect(page.getByRole('checkbox', { name: READING_ACTION }), `${mode}: Done reading ticks the linked action`)
          .toHaveAttribute('aria-checked', 'true');
      }
    }

    // The script and size chosen in verse mode are kept after a reload (saved for the member).
    await page.goto('/grow/quran/read?track=1');
    await page.reload();
    const settings = await openSettings(page);
    await expect(settings.getByRole('radio', { name: 'Verse by verse' })).toHaveAttribute('aria-checked', 'true');
    await expect(settings.getByLabel('Arabic script', { exact: true })).toHaveValue('indopak');
    await expect(settings.getByLabel('Arabic text size', { exact: true })).toHaveValue('4');
    expect(await fits(page)).toBe(true);

    // Put the member's reader back to the defaults for the next run.
    await settings.getByRole('radio', { name: 'Page by page' }).click();
    await settings.getByLabel('Arabic script', { exact: true }).selectOption('qpc');
    await settings.getByLabel('Arabic text size', { exact: true }).selectOption('2');
    await settings.getByRole('button', { name: 'Done', exact: true }).click();
    await page.reload();
    const reopened = await openSettings(page);
    await expect(reopened.getByRole('radio', { name: 'Page by page' })).toHaveAttribute('aria-checked', 'true');
    expect(seen.pageErrors).toEqual([]);
  });

  test('G-16: the language chosen in You shows in the ayah sheet, with tafsir, and the sources are credited', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== '390', 'runs once: it changes the member’s translation language');
    test.setTimeout(120_000);
    const seen = watch(page);
    await signIn(page);

    const choose = async (code: 'yo' | 'en') => {
      await page.goto('/you/settings');
      const language = page.getByLabel('Translation language', { exact: true });
      await expect(language).toBeEnabled();
      if ((await language.inputValue()) !== code) {
        await language.selectOption(code);
        await expect(page.getByText('Translation language saved.')).toBeVisible();
      }
      await expect(language).toHaveValue(code);
    };
    const openAyah = async () => {
      await page.goto('/grow/quran/read?page=1');
      // The ayah number opens the sheet on the printed page (G-15c c1).
      const settings = await openSettings(page);
      await settings.getByRole('radio', { name: 'Page by page' }).click();
      await settings.getByRole('button', { name: 'Done', exact: true }).click();
      await expect(page.getByRole('region', { name: 'Mushaf page 1' })).toBeVisible({ timeout: 30_000 });
      await page.locator('[data-ayah-end][data-key="1:2"]').first().click();
      const sheet = page.getByRole('dialog', { name: 'Al-Fatihah, ayah 2' });
      await expect(sheet).toBeVisible();
      return sheet;
    };

    // Yoruba (QuranEnc) first; if staging can't serve it, Quran Foundation's English, as agreed on #27.
    await choose('yo');
    // Full credits remain in Settings alongside the edition credits on the sheet.
    const credit = page.getByText(/^Quran data provided by Quran Foundation/);
    await expect(credit).toContainText('Quran Foundation');
    await expect(credit).toContainText('QuranEnc.com');
    await expect(credit).toContainText('Abu Rahima Mikail');
    let sheet = await openAyah();
    let translation = sheet.getByRole('region', { name: 'Translation' });
    const yoruba = translation.locator('[lang="yo"]');
    const unavailable = translation.getByText('Translation is unavailable.');
    await expect(yoruba.or(unavailable)).toBeVisible();
    if (await unavailable.isVisible()) {
      testInfo.annotations.push({ type: 'note', description: 'Yoruba isn’t served on staging; checked Quran Foundation’s English instead' });
      await choose('en');
      sheet = await openAyah();
      translation = sheet.getByRole('region', { name: 'Translation' });
      await expect(translation.locator('[lang="en"]')).toBeVisible();
    }
    await expect(translation).not.toHaveText(/^\s*$/);
    expect(await fits(page)).toBe(true);

    const source = await translation.locator('[lang="yo"]').count() ? 'QuranEnc.com' : 'Quran Foundation';
    await expect(translation).toContainText('· ' + source);

    // Tafsir, under the name of its source.
    await sheet.getByRole('button', { name: 'Tafsir' }).click();
    await expect(sheet.getByRole('radio', { name: 'Ibn Kathir' })).toHaveAttribute('aria-checked', 'true');
    await expect(sheet.getByText('Loading tafsir…')).toBeHidden();
    await expect(sheet.getByText(/Tafsir is unavailable/)).toBeHidden();
    const tafsir = sheet.locator('[aria-labelledby$="-tafsir"] div[lang]');
    await expect(tafsir).toBeVisible();
    await expect(sheet.getByRole('region', { name: 'Tafsir' })).toContainText('· Quran Foundation');
    await sheet.screenshot({ path: 'test-results/screens/390/ayah-sources.png' });
    expect((await tafsir.innerText()).trim().length).toBeGreaterThan(20);
    expect(await fits(page)).toBe(true);
    await sheet.getByRole('button', { name: 'Close' }).click();

    await choose('en');
    expect(seen.pageErrors).toEqual([]);
  });
});
