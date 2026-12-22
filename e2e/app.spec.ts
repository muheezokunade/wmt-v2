import { expect, test } from '@playwright/test';
import { checkScreen, hasMember, signIn, watch } from './support';

// The app's main screens, signed in as the staging test member (e2e/setup-member.mjs).
const SCREENS: Array<{ name: string; path: string; heading?: string | RegExp }> = [
  { name: 'today', path: '/today', heading: 'Today' },
  { name: 'goals', path: '/goals', heading: 'Goals' },
  { name: 'goals-plan', path: '/goals/plan' },
  { name: 'goals-new', path: '/goals/new' },
  { name: 'community', path: '/community', heading: 'Community' },
  { name: 'community-family', path: '/community/family', heading: 'Community' },
  { name: 'grow', path: '/grow', heading: 'Grow' },
  { name: 'you', path: '/you', heading: 'You' },
  { name: 'you-settings', path: '/you/settings', heading: 'Settings' },
  { name: 'today-close', path: '/today/close', heading: 'Close your day' },
  { name: 'you-grace', path: '/you/grace', heading: 'Leave and grace' },
  { name: 'you-grace-comeback', path: '/you/grace/comeback', heading: 'Comeback mode' },
  { name: 'you-grace-pause', path: '/you/grace/pause', heading: 'Request a pause' },
  { name: 'today-week', path: '/today/week', heading: / of 5 · / },
  { name: 'notifications', path: '/notifications', heading: 'Notifications' },
  { name: 'goals-year', path: '/goals/year', heading: 'Goals' },
  { name: 'grow-learn', path: '/grow/learn', heading: 'Grow' },
  { name: 'grow-money', path: '/grow/money', heading: 'Grow' },
  { name: 'you-certificates', path: '/you/certificates', heading: 'Medals and certificates' },
  { name: 'admin-members', path: '/admin/members', heading: 'Members' }, // the test member isn't an admin: the refusal
  // D-11: the first 10 days, each step as it looks (viewing doesn't change anything).
  { name: 'welcome-1', path: '/welcome/1' },
  { name: 'welcome-2', path: '/welcome/2' },
  { name: 'welcome-3', path: '/welcome/3' },
  { name: 'welcome-4', path: '/welcome/4' },
  { name: 'welcome-5', path: '/welcome/5' },
  { name: 'welcome-6', path: '/welcome/6' },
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

  // D-02 done when: ticking updates the ring at once and survives a refresh. Once, at 390, so the
  // three widths don't tick the same action at the same time. Puts the action back afterwards.
  test('Today: a tick moves the ring at once and survives a refresh', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== '390', 'runs once');
    await signIn(page);
    await page.goto('/today');
    const action = page.getByRole('checkbox', { name: /Walk 6,000 steps/ });
    const failed = page.getByText("We couldn't load your day");
    await expect(action.or(failed)).toBeVisible();
    // A PR preview talks to staging, which only gets a PR's migrations when it merges.
    test.skip(await failed.isVisible(), 'my_day is not on staging yet (its migration merges with D-02)');
    test.skip(await action.isDisabled(), 'the day has locked (after 11pm Lagos time)');

    const ring = page.getByLabel(/Your day from 5am/).locator('div', { hasText: '%' }).first();
    const before = await action.getAttribute('aria-checked');
    const pctBefore = await ring.innerText();
    await action.click();
    // D-17: confirm first (tick or untick), then the ring moves.
    await page.getByRole('dialog').getByRole('button', { name: before === 'true' ? 'Yes, uncheck it' : 'Yes, Alhamdulillah' }).click();
    const after = before === 'true' ? 'false' : 'true';
    await expect(action).toHaveAttribute('aria-checked', after);
    await expect(ring).not.toHaveText(pctBefore);

    // Sent before the refresh, so the refresh shows what the server kept.
    await expect.poll(() => page.evaluate(() => window.localStorage.getItem('wmt.pending-ticks.v1'))).toBeNull();
    await page.reload();
    await expect(page.getByRole('checkbox', { name: /Walk 6,000 steps/ })).toHaveAttribute('aria-checked', after);

    await page.getByRole('checkbox', { name: /Walk 6,000 steps/ }).click();
    await page.getByRole('dialog').getByRole('button', { name: after === 'true' ? 'Yes, uncheck it' : 'Yes, Alhamdulillah' }).click();
    await expect(page.getByRole('checkbox', { name: /Walk 6,000 steps/ })).toHaveAttribute('aria-checked', before ?? 'false');
    // The last tap must reach the server before the page closes, or the next run of this PR's test
    // member starts from the other state (12 Dec, #193: the run after began ticked).
    await expect.poll(() => page.evaluate(() => window.localStorage.getItem('wmt.pending-ticks.v1'))).toBeNull();
  });
});
