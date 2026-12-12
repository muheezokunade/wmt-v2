import { expect, test } from '@playwright/test';
import { checkScreen, watch } from './support';

// Screens anyone can open, signed out.
const SCREENS: Array<{ name: string; path: string; heading?: string | RegExp }> = [
  { name: 'home', path: '/' },
  { name: 'signin', path: '/signin' },
  { name: 'privacy', path: '/privacy', heading: /privacy/i },
  { name: 'terms', path: '/terms', heading: /terms/i },
  { name: 'contact', path: '/contact' },
  { name: 'not-found', path: '/this-page-does-not-exist' },
];

for (const screen of SCREENS) {
  test(`public: ${screen.name}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await page.goto(screen.path);
    await checkScreen(page, testInfo, seen, `public-${screen.name}`, screen.heading);
  });
}

test('signed out, the app sends you to sign in', async ({ page }) => {
  await page.goto('/today');
  await expect(page).toHaveURL(/\/signin/);
});
