import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from './helpers/test';
import { checkScreen, watch } from './support';

// MISSED-DAY-PAGE (Muheez, 23 Dec): "See what happened" opens a missed day whole. Sample data, no sign-in, in Plain, Dawn
// and Dusk (LOOKS_ON=1), at every width the run has, and at 200% text.
const axeSource = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const LOOKS = ['plain', 'dawn', 'dusk'] as const;
const yesterday = () => new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);

async function sound(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'nothing sideways').toBe(true);
  await page.evaluate(axeSource);
  expect(await page.evaluate(async () =>
    (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string }> }> } }).axe.run({ runOnly: ['wcag2a', 'wcag2aa'] })).violations.map((v) => v.id))).toEqual([]);
}
async function look(page: Page, choice: (typeof LOOKS)[number]) {
  await page.addInitScript((l) => window.localStorage.setItem('wmt.look', l), choice);
  await page.goto('/dev/today');
  const shown = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
  if (process.env.LOOKS_ON === '1') expect(shown).toBe(choice);
  else test.skip(choice !== 'plain' && shown !== choice, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
}

for (const l of LOOKS) {
  test(`MISSED-DAY-PAGE: every reason, in ${l}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await look(page, l);
    const cases: Array<[string, RegExp]> = [
      ['must', /^“Read the Quran” is a MUST, and it wasn’t ticked before 11:00pm\.$/], ['under', /^A day needs 80%, and this one closed at 60%\.$/],
      ['both', /A day also needs 80%\.$/], ['overdue', /^Your voice note for .* was overdue when ticking closed, so the day didn’t count\.$/],
      ['nothing', /^No actions were ticked before 11:00pm\.$/], ['undone', /^An admin undid this since/], ['pardoned', /^It was pardoned since/],
      ['aside', /Only you see them here\.$/], ['late', /^Ticked at 11:20pm, after ticking closed/], ['long', /^“Read Surah Al-Kahf/], ['none', /^There’s nothing to show for this day\./],
    ];
    for (const [why, words] of cases) {
      await page.goto(`/dev/today/missed/${yesterday()}?why=${why}`);
      await expect(page.getByText(words)).toBeVisible();
      await sound(page);
    }
    await page.goto(`/dev/today/missed/${yesterday()}`);
    await expect(page.getByText('12 of 15 done')).toBeVisible();
    await checkScreen(page, testInfo, seen, `missed-day-${l}`, 'What happened');
    expect(seen.pageErrors).toEqual([]);
  });

  test(`MISSED-DAY-PAGE: at 200% text, in ${l}`, async ({ page }) => {
    await look(page, l);
    for (const why of ['must', 'long']) {
      await page.goto(`/dev/today/missed/${yesterday()}?why=${why}`);
      await expect(page.getByRole('heading', { name: /^Done/ })).toBeVisible();
      await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), why).toBe(true);
    }
  });

  test(`MISSED-DAY-PAGE: an admin opens it from the list and comes back, in ${l}`, async ({ page }) => {
    await look(page, l);
    await page.goto('/dev/you/missed-days');
    const see = page.getByRole('link', { name: /^See what happened: Tunde/ }).first();
    await expect(see).toBeVisible();
    await sound(page);
    await see.click();
    await expect(page.getByText('Left undone: Read the Quran (MUST)', { exact: true })).toBeVisible();
    await expect(page).toHaveURL(/\/missed-days\/day$/);
    await expect(page.getByRole('link', { name: 'Send voice note' })).toHaveCount(0);
    await expect(page.getByText(/^Set aside/)).toHaveCount(0);
    await sound(page);
    await page.getByRole('button', { name: 'Back' }).click();
    await expect(page.getByRole('heading', { name: 'Missed days' })).toBeVisible();
    // Their place is kept: the filter, how far down, and the row they opened. The reason in a row is never cut.
    await page.getByRole('button', { name: /^All \d/ }).click();
    const last = page.getByRole('link', { name: /^See what happened/ }).last();
    const row = page.locator('section', { has: page.getByRole('link', { name: /^See what happened/ }) }).getByText(/^Missed .*: /).first();
    expect(await row.evaluate((el) => el.scrollWidth <= el.clientWidth && getComputedStyle(el).whiteSpace === 'normal')).toBe(true);
    await last.scrollIntoViewIfNeeded();
    const name = (await last.getAttribute('aria-label'))!, at = await page.evaluate(() => window.scrollY);
    await last.click();
    await page.getByRole('button', { name: 'Back' }).click();
    await expect(page.getByRole('button', { name: /^All \d/ })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('link', { name, exact: true }).last()).toBeFocused();
    expect(Math.abs((await page.evaluate(() => window.scrollY)) - at)).toBeLessThan(3);
  });
}
