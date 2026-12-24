import { expect, test } from '@playwright/test';
import { checkScreen, hasMember, signIn, watch } from './support';

// D-09 Done when ("every Sunday each member sees their week in cards"), on the staging test member's REAL
// week, not the /dev sample: Today offers "Your week is ready", and the story opens and goes through all
// five cards (no sideways scroll, no uncaught errors; checkScreen), then Done returns to Today.
// my_weekly_story always has a week to show (last week's until Sunday 6pm, then this week's), so this
// runs any day. Read-only: answers stay in this browser's storage.
test.describe('Weekly story, signed in', () => {
  test.skip(!hasMember(), 'No staging test member (e2e/setup-member.mjs has not run)');

  test('a member opens their week from Today and goes through all five cards', async ({ page }, testInfo) => {
    const seen = watch(page);
    await signIn(page);
    await page.goto('/today');
    const week = page.getByRole('link', { name: /Your week is ready/ });
    await expect(week).toBeVisible({ timeout: 15_000 });
    await week.click();
    await expect(page).toHaveURL(/\/today\/week$/);

    const story = page.getByRole('region', { name: 'Weekly story' });
    await expect(story).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Story cards' }).getByRole('button')).toHaveCount(5);
    for (let card = 1; card <= 5; card += 1) {
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(new RegExp(`^${card} of 5 · `));
      const fits = await story.evaluate((el) => el.scrollWidth <= el.clientWidth && document.documentElement.scrollWidth <= innerWidth);
      expect(fits, `card ${card} fits without sideways scroll`).toBe(true);
      if (card === 1) await checkScreen(page, testInfo, seen, 'weekly-story-member', /^1 of 5 · /);
      if (card < 5) await page.getByRole('button', { name: 'Next', exact: true }).click();
    }
    await page.waitForTimeout(600); // as a person would: a quicker second tap on the same spot is ignored (lib/secondTap.ts)
    await page.getByRole('link', { name: 'Done' }).click();
    await expect(page).toHaveURL(/\/today$/);
    expect(seen.pageErrors, 'uncaught errors in the weekly story').toEqual([]);
  });
});
