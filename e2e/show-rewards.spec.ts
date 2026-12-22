import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, watch } from './support';

// SHOW-REWARDS (#27, Reviewer 19 Dec): You › Medals and certificates, every belt and streak still to earn, and the
// coin shop's balance and how coins are earned. A member with 0 XP and 0 coins (?zero), sample data only.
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
  test(`SHOW-REWARDS: medals, certificates and coins at 0 XP in ${look}`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== '390', 'phone width; the screens are single-column');
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);

    // You: one row for medals and certificates; Coins opens the balance.
    await page.goto('/dev/you?zero&member');
    const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(showing).toBe(look);
    else test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    await expect(page.getByRole('link', { name: /^Medals and certificates/ })).toHaveAttribute('href', '/you/certificates');
    await expect(page.getByRole('link', { name: /^Coins/ })).toHaveAttribute('href', '/you/shop');

    // Nothing earned yet: every belt and streak, with its medal and what it takes.
    await page.goto('/dev/you/certificates?zero&member');
    const ahead = page.getByRole('region', { name: 'Still to earn' });
    await expect(ahead.getByRole('listitem')).toHaveCount(8);
    await expect(ahead.getByText('Reach 1,000 XP')).toBeVisible();
    await expect(ahead.getByText('Reach 36,000 XP')).toBeVisible();
    await expect(ahead.getByRole('listitem').filter({ has: page.locator('[data-testid="medal-art"], svg') })).toHaveCount(8); // each with its medal (N-87)
    if (process.env.VITE_MEDALS === 'true') await expect(page.getByRole('link', { name: /See every medal/ })).toBeVisible();
    await checkScreen(page, testInfo, seen, `show-rewards-certificates-zero-${look}`, 'Medals and certificates');
    await noAxeFailures(page, 'certificates');

    // Some earned: those are listed, and drop out of what's still to earn.
    await page.goto('/dev/you/certificates?week&member');
    await expect(page.getByRole('link', { name: /Yellow belt/ })).toBeVisible();
    await expect(ahead.getByRole('listitem')).toHaveCount(6);
    await noAxeFailures(page, 'certificates-earned');

    // Coins: 0, closed and open, with how they're earned.
    await page.goto('/dev/you/shop?zero&closed&member');
    await expect(page.getByRole('region', { name: 'Your coins' })).toContainText('0');
    await expect(page.getByRole('region', { name: 'How you earn coins' }).getByRole('listitem')).toHaveCount(4); // the preview has invites on (N-84)
    await checkScreen(page, testInfo, seen, `show-rewards-coins-closed-${look}`, 'Coin shop');
    await noAxeFailures(page, 'coins-closed');
    await page.goto('/dev/you/shop?zero&empty&member');
    await expect(page.getByText(/No rewards yet/)).toBeVisible();
    await expect(page.getByRole('region', { name: 'How you earn coins' })).toBeVisible();
    await checkScreen(page, testInfo, seen, `show-rewards-coins-open-${look}`, 'Coin shop');
    await noAxeFailures(page, 'coins-open');
  });
}

// The medal case itself, with nothing earned, in the same three looks (it opens from the certificates page).
test('SHOW-REWARDS: the medal case with nothing earned yet', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== '390', 'phone width');
  const seen = watch(page);
  await page.goto('/dev/medals?none');
  await expect(page.getByRole('heading', { name: 'Still to earn' })).toBeVisible();
  await checkScreen(page, testInfo, seen, 'show-rewards-medals-none', 'Medals');
  await noAxeFailures(page, 'medals-none');
});
