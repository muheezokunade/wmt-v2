import { expect, test } from '@playwright/test';
import { checkScreen, fixtureSession, hasFixture, signIn, watch } from './support';

// G-02 strict standard (#27, 12 Dec): "family standings with families that have points, and Share my season
// producing the card". On staging's real data: "QA season (staging only)" (e2e/setup-season.sql), ended,
// with Storyfix (a synthetic fixture) as a finisher in a family. Signed in as Storyfix: Community →
// Seasons → the season; Families lists Storyfix's family with points; Share my season hands the
// phone's share sheet a PNG card. Read-only.
test.describe('Seasons, signed in', () => {
  test.skip(!hasFixture('story'), 'No Storyfix session (e2e/setup-fixture-session.mjs story did not run)');

  test('an ended season: families with points, and Share my season makes the card', async ({ page }, testInfo) => {
    const seen = watch(page);
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'canShare', { value: () => true });
      Object.defineProperty(navigator, 'share', {
        value: ({ files }: { files?: File[] }) => {
          document.documentElement.dataset.sharedImage = files?.[0]?.size ? files[0].type : '';
          return Promise.resolve();
        },
      });
    });
    await signIn(page, fixtureSession('story'));
    await page.goto('/community');
    await page.getByRole('tab', { name: 'Seasons' }).or(page.getByRole('button', { name: 'Seasons', exact: true })).first().click();
    const season = page.getByRole('link', { name: /QA season \(staging only\)/ });
    await expect(season, 'the QA season is listed (e2e/setup-season.sql)').toBeVisible({ timeout: 15_000 });
    await season.click();
    await expect(page).toHaveURL(/\/community\/seasons\/[0-9a-f-]{36}$/);

    const families = page.getByRole('region', { name: 'Families' }).or(page.locator('section[aria-labelledby="season-families"]')).first();
    await expect(families.getByRole('listitem').first()).toBeVisible();
    // Each family row ends with its average points; at least one has more than 0.
    await expect(families).not.toContainText('No family has points yet.');
    await expect(families.getByRole('listitem').filter({ hasText: /\d/ }).first()).toBeVisible();
    await checkScreen(page, testInfo, seen, 'season-ended');

    await page.getByRole('button', { name: 'Share my season' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-shared-image', 'image/png');
    expect(seen.pageErrors, 'uncaught errors on the season page').toEqual([]);
  });
});
