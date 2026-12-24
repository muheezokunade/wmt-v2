import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, watch } from './support';

// Evaluated, not added as a script tag: the page's Content-Security-Policy (AUD-07) refuses those.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

async function noAxeFailures(page: Page, name: string) {
  await page.evaluate(axe);
  expect(await page.evaluate(async () => (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: unknown }> }> }> } }).axe.run({
    // The previews stand alone, without the app's own <main>.
    rules: { region: { enabled: false }, 'landmark-one-main': { enabled: false } },
  })).violations.map((v) => `${v.id}: ${JSON.stringify(v.nodes.map((n) => n.target))}`)), name).toEqual([]);
}

const NO_BUDDY = "You don't have a buddy yet. An admin will pair you soon.";

// MY-BUDDY (#27, Reviewer 20 Dec): Your buddy on Today and You, sample data and no sign-in, in each look at 390, 820 and 1440.
for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`MY-BUDDY: Your buddy on Today and You in ${look}`, async ({ page }, testInfo) => {
    test.slow();
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);

    await page.goto('/dev/today?missed');
    const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(showing).toBe(look);
    else test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    const card = page.getByRole('region', { name: 'Your buddy' });
    await expect(card.getByRole('link', { name: /Abdullah/ })).toHaveAttribute('href', '/community/family');
    // M-14: they missed yesterday, so it says that in red, and asks once. TODAY-BACK: today's % stays on the right (Reviewer, 24 Dec).
    // The sample's missed day is a fixed date: "yesterday" only on the day after it.
    const missed = card.getByText(/^Missed (yesterday|\w{3} \d+ \w{3})$/);
    await expect(missed).toBeVisible();
    await expect(missed).toHaveClass(/subMissed/);
    await expect(page.getByRole('link', { name: 'Record voice note' })).toHaveAttribute('href', '/today/item/dev-buddy');
    await checkScreen(page, testInfo, seen, `my-buddy-today-${look}`, 'Today');
    await noAxeFailures(page, 'today with a buddy');

    // Both of us missed: mine is a card under the list, theirs is on their card. Overdue, theirs is asked for at the top only.
    await page.goto('/dev/today?missed=both');
    await expect(page.getByRole('region', { name: 'Next step' }).getByRole('link', { name: 'Record voice note' })).toHaveAttribute('href', '/today/item/dev-reflection');
    await expect(card.getByRole('link', { name: 'Record voice note' })).toHaveAttribute('href', '/today/item/dev-buddy');
    const [who, button] = [(await card.getByRole('link', { name: /Abdullah/ }).boundingBox())!, (await card.getByRole('link', { name: 'Record voice note' }).boundingBox())!];
    expect(button.y, 'the button is under their name, not on it').toBeGreaterThanOrEqual(who.y + who.height);
    await page.goto('/dev/today?overdue=buddy');
    await expect(page.getByRole('link', { name: 'Record voice note' })).toHaveCount(1);
    await expect(card.getByText(/^Missed \w{3} \d+ \w{3}$/)).toBeVisible();
    const [face, box] = [(await card.getByRole('link', { name: /Abdullah/ }).locator('span').first().boundingBox())!, (await card.boundingBox())!];
    expect(face.x - box.x, 'their ring stays on the left').toBeLessThan(24);
    await noAxeFailures(page, 'today with an overdue note to my buddy');

    await page.goto('/dev/today?heard');
    await expect(card.getByText('Ihsan family')).toBeVisible();
    await expect(card.getByText('90% today, on track')).toBeAttached();
    await expect(page.getByRole('region', { name: 'Your buddy' }).getByRole('link', { name: 'Listen' })).toHaveAttribute('href', '/today/item/dev-heard');

    await page.goto('/dev/today?nobuddy');
    await expect(page.getByRole('region', { name: 'Your buddy' })).toContainText(NO_BUDDY);
    await checkScreen(page, testInfo, seen, `my-buddy-today-none-${look}`, 'Today');
    await noAxeFailures(page, 'today with no buddy');

    await page.goto('/dev/you');
    const row = page.getByRole('link', { name: /^Your buddy/ });
    await expect(row).toContainText('Abdullah');
    await expect(row).toContainText('Ihsan family');
    await expect(row).toHaveAttribute('href', '/community/family');
    await checkScreen(page, testInfo, seen, `my-buddy-you-${look}`, 'You');
    await noAxeFailures(page, 'you with a buddy');

    await page.goto('/dev/you?support');
    // The sample page is an admin's: no buddy, and the card opens the page where buddies are paired. A member's doesn't open.
    await expect(page.getByRole('link', { name: /^Your buddy.*No buddy yet/ })).toHaveAttribute('href', '/admin/families');
    await noAxeFailures(page, 'you with only a support pair');
    await page.goto('/dev/you?support&member');
    await expect(page.getByText('No buddy yet')).toBeVisible();
    await expect(page.getByRole('link', { name: /^Your buddy/ })).toHaveCount(0);
  });
}
