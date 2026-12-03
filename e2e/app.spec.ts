import { expect, test } from '@playwright/test';
import { checkScreen, hasMember, signIn, watch } from './support';

// The app's main screens, signed in as the staging test member (e2e/setup-member.mjs).
const SCREENS: Array<{ name: string; path: string; heading?: string | RegExp }> = [
  { name: 'today', path: '/today', heading: 'Today' },
  { name: 'goals', path: '/goals', heading: 'Goals' },
  { name: 'goals-plan', path: '/goals/plan' },
  { name: 'goals-new', path: '/goals/new' },
  { name: 'community', path: '/community', heading: 'Community' },
  { name: 'community-family', path: '/community/family', heading: 'Family' },
  { name: 'grow', path: '/grow', heading: 'Grow' },
  { name: 'you', path: '/you', heading: 'You' },
  { name: 'you-settings', path: '/you/settings', heading: 'Settings' },
];

test.describe('signed in', () => {
  test.skip(!hasMember(), 'No staging test member (e2e/setup-member.mjs has not run)');

  for (const screen of SCREENS) {
    test(`app: ${screen.name}`, async ({ page }, testInfo) => {
      const seen = watch(page);
      await signIn(page);
      await page.goto(screen.path);
      await expect(page).not.toHaveURL(/\/signin/);
      await checkScreen(page, testInfo, seen, `app-${screen.name}`, screen.heading);
    });
  }

  test('the bottom navigation reaches every tab', async ({ page }) => {
    await signIn(page);
    await page.goto('/today');
    const nav = page.getByRole('navigation', { name: 'Main' });
    for (const tab of ['Goals', 'Community', 'Grow', 'You', 'Today']) {
      await nav.getByRole('link', { name: tab }).click();
      await expect(page.locator('h1').first()).toHaveText(tab);
    }
  });
});
