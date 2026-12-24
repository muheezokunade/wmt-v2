import { expect, test } from '@playwright/test';
import { checkScreen, fixtureSession, hasFixture, signIn, watch } from './support';

// G-04 Done when (Reviewer, #27, 13 Dec 16:10): "a member crossing 4,000 XP is promoted to Green at once,
// with the celebration and certificate". A fresh synthetic member at 3,995 XP (e2e/setup-belt.*) closes
// their day in the app (+5 XP): Today then shows the Green belt celebration, and You → Certificates lists
// the Green belt. Once, at 390 (one member per run; a belt is reached only once).
test.describe('Belts, signed in', () => {
  test.skip(!hasFixture('belt'), 'No belt test member (e2e/setup-belt.mjs did not run)');

  test('closing the day crosses 4,000 XP: Green at once, with the celebration and the certificate', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== '390', 'runs once');
    const seen = watch(page);
    await signIn(page, fixtureSession('belt'));

    await page.goto('/today');
    await expect(page.locator('h1').first()).toBeVisible();
    await expect(page.getByRole('dialog', { name: /belt$/ }), 'no celebration before the crossing').toHaveCount(0);

    await expect(page.getByText('3,995', { exact: true })).toBeVisible();

    // Through the app, with no reload: a reload would hide numbers the app forgot to read again.
    await page.getByRole('link', { name: /Close your day/ }).click();
    await page.getByRole('radio').first().click();
    await page.getByLabel('One thing you are grateful for').fill('Showing up today.');
    await page.getByRole('button', { name: 'Close my day' }).click();
    await expect(page.getByText('Jazaakumullahu khayran for showing up today.')).toBeVisible();

    // At once: the next screen the member sees is the Green belt celebration.
    await page.getByRole('link', { name: 'Back to Today' }).click();
    const sheet = page.getByRole('dialog', { name: 'Green belt' });
    await expect(sheet).toBeVisible({ timeout: 15_000 });
    await expect(sheet).toContainText("Alhamdulillah, you've reached the Green belt.");
    await expect(page.getByText('4,000', { exact: true }), 'the XP that earned it').toBeVisible();
    await checkScreen(page, testInfo, seen, 'belt-green-celebration');
    await sheet.getByRole('button', { name: 'Alhamdulillah' }).click();
    await expect(sheet).toBeHidden();

    await page.goto('/you/certificates');
    await expect(page.getByText(/Green belt/).first()).toBeVisible({ timeout: 15_000 });
    expect(seen.pageErrors, 'uncaught errors').toEqual([]);
  });
});
