import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, hasMember, signIn, watch } from './support';

// CARD-02, part 2: where the new cards are shared from. Made-up members and numbers, no sign-in, but for the last.
// Evaluated, not added as a script tag: the page's Content-Security-Policy (AUD-07) refuses those.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
async function noAxeFailures(page: Page, name: string) {
  await page.evaluate(axe);
  expect(await page.evaluate(async () => (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: unknown }> }> }> } }).axe.run({
    rules: { region: { enabled: false }, 'landmark-one-main': { enabled: false } },
  })).violations.map((v) => `${v.id}: ${JSON.stringify(v.nodes.map((n) => n.target))}`)), name).toEqual([]);
}

const year = () => new Date().getFullYear() + (new Date().getMonth() === 11 ? 1 : 0);
const PLACES: { name: string; path: string; share: () => string | RegExp; card: () => RegExp }[] = [
  { name: 'year-goals', path: '/dev/goals/year', share: () => `Share my ${year()} goals`, card: () => new RegExp(`MY ${year()} GOALS\\. Bismillah`) },
  { name: 'goal-achieved', path: '/dev/goals', share: () => 'Share “Walk 8,000 steps a day”', card: () => /GOAL ACHIEVED · HEALTH\. 30\/30/ },
  { name: 'khatm', path: '/dev/quran', share: () => 'Share your khatm', card: () => /KHATM COMPLETE\. Alhamdulillah, I finished the Qur’an/ },
  { name: 'family-week', path: '/dev/family', share: () => 'Share your family’s week', card: () => /IHSAN FAMILY · LAST WEEK\. 86%/ },
  { name: 'giving', path: '/dev/donations', share: () => 'Share what WMT members gave', card: () => /GIVING · DECEMBER\. ₦245k/ },
  { name: 'manifesto', path: '/dev/you/manifesto', share: () => 'Share our manifesto', card: () => /THE WMT MANIFESTO\. We move tomorrow, but we act today\./ },
];

for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`CARD-02: where the new cards are shared, screens in ${look}`, async ({ page }, testInfo) => {
    test.slow();
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/dev/goals/year?cards=new');
    const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(showing).toBe(look);
    else test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    const write = page.getByRole('button', { name: `Write my ${year()} goals` });
    await expect(write).toBeVisible();
    await checkScreen(page, testInfo, seen, `year-goals-none-${look}`);
    await write.click();
    await page.getByRole('textbox', { name: 'Goal 1' }).fill('Finish the Qur’an twice');
    await page.getByRole('button', { name: 'Add another goal' }).click();
    await checkScreen(page, testInfo, seen, `year-goals-writing-${look}`);
    await noAxeFailures(page, 'writing year goals');
    for (const place of PLACES) {
      await page.goto(`${place.path}?cards`);
      const button = page.getByRole('button', { name: place.share(), exact: true });
      await expect(button, place.name).toBeVisible();
      // Nothing opens by itself.
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await checkScreen(page, testInfo, seen, `${place.name}-offer-${look}`);
      await noAxeFailures(page, place.name);
      await button.click();
      await expect(page.getByRole('dialog', { name: 'Share your card' }).getByRole('img', { name: place.card() }), place.name).toBeVisible();
    }
    await page.goto('/dev/you/settings?cards');
    const choice = page.getByRole('switch', { name: 'Don’t offer me worship share cards' });
    await expect(choice).toHaveAttribute('aria-checked', 'false');
    await choice.scrollIntoViewIfNeeded();
    await checkScreen(page, testInfo, seen, `worship-cards-setting-${look}`);
  });
}

test('CARD-02: switched off, no screen offers a new card', async ({ page }) => {
  for (const place of PLACES) {
    await page.goto(place.path);
    await expect(page.locator('h1').first()).toBeVisible();
    await expect(page.getByRole('button', { name: place.share(), exact: true }), place.name).toHaveCount(0);
  }
  await page.goto('/dev/you/settings');
  await expect(page.getByRole('heading', { name: 'Your data' })).toBeVisible();
  await expect(page.getByRole('switch', { name: /worship share cards/ })).toHaveCount(0);
});

// Signed in, against the database (e2e/setup-share-cards.sql turns the flag on there).
test('CARD-02: write this year’s goals, keep them, and change them', async ({ page }, testInfo) => {
  test.skip(!hasMember() || !process.env.SHARE_CARDS, 'needs the local test member and the flag (e2e/setup-share-cards.sql)');
  test.skip(testInfo.project.name !== '390', 'runs once: the widths share one member');
  const seen = watch(page);
  await signIn(page);
  await page.goto('/goals/year');
  await page.getByRole('button', { name: `Write my ${year()} goals` }).click();
  await page.getByRole('textbox', { name: 'Goal 1' }).fill('Synthetic goal one');
  await page.getByRole('button', { name: 'Add another goal' }).click();
  await page.getByRole('textbox', { name: 'Goal 2' }).fill('Synthetic goal two');
  await page.getByRole('button', { name: 'Save my goals' }).click();
  await expect(page.getByRole('button', { name: `Share my ${year()} goals` })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('listitem').filter({ hasText: 'Synthetic goal' })).toHaveText([/one/, /two/]);
  await page.getByRole('button', { name: `Share my ${year()} goals` }).click();
  await expect(page.getByRole('dialog').getByRole('img', { name: /Bismillah/ })).toBeVisible();
  await checkScreen(page, testInfo, seen, 'year-goals-shared');
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('button', { name: 'Change them' }).click();
  await page.getByRole('textbox', { name: 'Goal 1' }).fill('');
  await page.getByRole('button', { name: 'Save my goals' }).click();
  await expect(page.getByRole('listitem').filter({ hasText: 'Synthetic goal' })).toHaveText([/two/]);
  // The setting, and back.
  await page.goto('/you/settings');
  const choice = page.getByRole('switch', { name: 'Don’t offer me worship share cards' });
  await choice.click();
  await expect(choice).toHaveAttribute('aria-checked', 'true');
  await page.reload();
  await expect(choice).toHaveAttribute('aria-checked', 'true');
  await choice.click();
  await expect(choice).toHaveAttribute('aria-checked', 'false');
});
