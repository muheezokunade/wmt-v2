import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from './helpers/test';
import { checkScreen, watch } from './support';

// QA-1f and QA-1g (#27, Reviewer 19 Dec): the last welcome step says what happens next, with the video on Today;
// an owner with no family is pointed to Admin › Families. Sample data only, at 390 in Plain, Dawn and Dusk.
// (QA-1e, "Your week is ready" after a full week, is covered by today.test.tsx and e2e/weekly-story-member.spec.ts.)
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
// The /dev preview has no app shell, so the two landmark rules are the app layout's job; every other rule runs.
async function noAxeFailures(page: Page, name: string) {
  await page.evaluate(axe);
  const violations = await page.evaluate(async () => {
    const run = (window as unknown as { axe: { run: (ctx: Document, opts: object) => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: unknown }> }> }> } }).axe.run;
    return (await run(document, { rules: { 'landmark-one-main': { enabled: false }, region: { enabled: false } } }))
      .violations.map((v) => `${v.id}: ${JSON.stringify(v.nodes.map((n) => n.target))}`);
  });
  expect(violations, name).toEqual([]);
}

for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`QA-1f and QA-1g in ${look}`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== '390', 'phone width');
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);

    // QA-1f, no family yet: what happens next, and the video on Today.
    await page.goto('/dev/welcome/6?none');
    const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(showing).toBe(look);
    else test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    const next = page.getByRole('region', { name: 'WHAT HAPPENS NEXT' });
    await expect(next).toContainText('Within 24 hours: we match you with a family.');
    await expect(next).toContainText('Tomorrow at Fajr: your first day starts.');
    await checkScreen(page, testInfo, seen, `qa1f-welcome-none-${look}`, 'One final connection.');
    await noAxeFailures(page, 'welcome-none');
    await next.getByRole('button', { name: /^Watch: your day on Today \(\d+s\)$/ }).click();
    await expect(page.getByRole('dialog', { name: 'Your day on Today' }).locator('video')).toHaveAttribute('src', '/howto/07-your-day-on-today.mp4');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Your day on Today' })).toHaveCount(0);

    // With a family: no 24-hours line.
    await page.goto('/dev/welcome/6');
    await expect(page.getByRole('region', { name: 'WHAT HAPPENS NEXT' })).not.toContainText('Within 24 hours');
    await noAxeFailures(page, 'welcome-family');

    // QA-1g: the owner with no family.
    await page.goto('/dev/family?none');
    await expect(page.getByText("You're not in a family.", { exact: false })).toBeVisible();
    await expect(page.getByRole('link', { name: 'See all families' })).toHaveAttribute('href', '/admin/families');
    await expect(page.getByText(/within 24 hours/)).toHaveCount(0);
    await checkScreen(page, testInfo, seen, `qa1g-family-owner-${look}`, 'Community');
    await noAxeFailures(page, 'family-owner');
  });
}
