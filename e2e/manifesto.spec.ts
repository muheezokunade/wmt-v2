import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, watch } from './support';

// MAN-01: Our manifesto on the website, in You → Settings and as the last step of joining, at 390, 820 and 1440,
// in Plain, Dawn and Dusk, with sample data and no sign-in. Loaded with page.evaluate: an inserted inline script
// is refused by the Content-Security-Policy (AUD-07).
const axeSource = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const LOOKS = ['plain', 'dawn', 'dusk'] as const;

/** preview: /dev/you has no app shell, whose main landmark holds every screen in the app. */
async function noAxeViolations(page: Page, preview = false) {
  await page.evaluate(axeSource);
  const options = preview ? { rules: { 'landmark-one-main': { enabled: false }, region: { enabled: false } } } : {};
  const violations = await page.evaluate(async (o) =>
    (await (window as unknown as { axe: { run: (c: Document, o: object) => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: unknown }> }> }> } }).axe.run(document, o))
      .violations.map((v) => `${v.id}: ${JSON.stringify(v.nodes.map((n) => n.target))}`), options);
  expect(violations).toEqual([]);
}

test('MAN-01: the manifesto on the website', async ({ page }, testInfo) => {
  const seen = watch(page);
  await page.goto('/about');
  await page.getByRole('link', { name: 'Read our manifesto' }).click();
  await expect(page).toHaveURL(/\/manifesto$/);
  await expect(page.getByRole('heading', { level: 2, name: 'So at WMT' })).toBeVisible();
  await expect(page.getByText("(Qur'an 13:11, Sahih International)")).toBeVisible();
  await checkScreen(page, testInfo, seen, 'manifesto-website', 'The WMT Manifesto');
  await noAxeViolations(page);
});

for (const look of LOOKS) {
  test(`MAN-01: manifesto screens in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/dev/you/manifesto');
    const shown = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(shown).toBe(look);
    else test.skip(look !== 'plain' && shown !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');

    await expect(page.getByRole('heading', { level: 2, name: 'The WMT Manifesto' })).toBeVisible();
    await checkScreen(page, testInfo, seen, `manifesto-settings-${look}`, 'Our manifesto');
    await noAxeViolations(page, true);

    // The last step of joining: the button stays on screen while the member reads, from the top to the end.
    await page.goto('/dev/welcome/manifesto');
    const bismillah = page.getByRole('button', { name: "I've read it, Bismillah" });
    await expect(page.getByRole('heading', { level: 1, name: 'The WMT Manifesto' })).toBeVisible();
    await expect(bismillah).toBeInViewport();
    await page.getByText('We choose progress over perfection.').scrollIntoViewIfNeeded();
    await expect(bismillah).toBeInViewport();
    await checkScreen(page, testInfo, seen, `manifesto-welcome-${look}`, 'The WMT Manifesto');
    await noAxeViolations(page);
  });
}
