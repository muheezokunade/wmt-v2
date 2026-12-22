import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, hasMember, signIn, watch } from './support';

// G-WR: the weekly goals review at 390, 820 and 1440, in Plain, Dawn and Dusk, with sample data and no
// sign-in (/dev/goals?weekly=…), and, signed in, switched off: the Goals tab shows no weekly card.
// Saving is covered by the database and unit tests (the preview talks to no database).
const axeSource = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const LOOKS = ['plain', 'dawn', 'dusk'] as const;

async function noAxeViolations(page: Page) {
  await page.evaluate(axeSource);
  // /dev/goals has no app shell, whose main landmark holds every screen in the app.
  const options = { rules: { 'landmark-one-main': { enabled: false }, region: { enabled: false } } };
  const violations = await page.evaluate(async (o) =>
    (await (window as unknown as { axe: { run: (c: Document, o: object) => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: unknown }> }> }> } }).axe.run(document, o))
      .violations.map((v) => `${v.id}: ${JSON.stringify(v.nodes.map((n) => n.target))}`), options);
  expect(violations).toEqual([]);
}

for (const look of LOOKS) {
  test(`G-WR: the weekly review in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);

    // Goals on Sunday: the card, and Start my review.
    await page.goto('/dev/goals?weekly=open');
    const shown = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(shown).toBe(look);
    else test.skip(look !== 'plain' && shown !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    await expect(page.getByText('Weekly review · Sunday')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Start my review' })).toBeVisible();
    await checkScreen(page, testInfo, seen, `weekly-card-${look}`, 'Goals');
    await noAxeViolations(page);

    // The review: each goal's week, keep or set an aim, one question. The button stays clear of the tab bar.
    await page.goto('/dev/goals/week?weekly=open');
    await expect(page.getByText('6 of 7 days · 86%')).toBeVisible();
    await expect(page.getByText('Aim was 4 days: 3 done')).toBeVisible();
    const walk = page.getByRole('radiogroup', { name: 'Next week, Walk 8,000 steps a day' });
    await walk.getByRole('radio', { name: 'Set an aim' }).click();
    await page.getByRole('combobox', { name: 'Days to aim for next week, Walk 8,000 steps a day' }).selectOption('5');
    await page.getByLabel('What will you do differently next week?', { exact: true }).fill('Walk after Asr.');
    const save = page.getByRole('button', { name: 'Save my review' });
    await save.scrollIntoViewIfNeeded();
    await expect(save).toBeInViewport();
    await checkScreen(page, testInfo, seen, `weekly-review-${look}`, 'Weekly review');
    await noAxeViolations(page);

    // Mid-week: the week so far, no form.
    await page.goto('/dev/goals/week?weekly=closed');
    await expect(page.getByText(/Your weekly review opens on Sunday/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save my review' })).toHaveCount(0);
    await noAxeViolations(page);
  });
}

test('G-WR: switched off, the member sees no weekly card', async ({ page }, testInfo) => {
  test.skip(!hasMember(), 'needs the test member');
  const seen = watch(page);
  await signIn(page);
  await page.goto('/goals');
  await expect(page.getByRole('heading', { name: 'Goals' }).first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  await expect(page.getByText('Weekly review · Sunday')).toHaveCount(0);
  await checkScreen(page, testInfo, seen, 'weekly-off-goals', 'Goals');
});
