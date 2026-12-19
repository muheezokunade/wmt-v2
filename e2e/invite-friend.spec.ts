import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, watch } from './support';

// Evaluated, not added as a script tag: the page's Content-Security-Policy (AUD-07) refuses those.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

async function noAxeFailures(page: Page, name: string) {
  await page.evaluate(axe);
  expect(await page.evaluate(async () => (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: unknown }> }> }> } }).axe.run({
    rules: { region: { enabled: false }, 'landmark-one-main': { enabled: false } },
  })).violations.map((v) => `${v.id}: ${JSON.stringify(v.nodes.map((n) => n.target))}`)), name).toEqual([]);
}

// INVITE-1, made-up data and no sign-in: her link and friends, and the admins' list, in each look.
for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`INVITE-1: invite screens in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/dev/you/invite');
    const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(showing).toBe(look);
    else test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');

    await expect(page.getByTestId('friend-link')).toContainText('/join/2027?friend=K7MQ2RXA');
    await expect(page.getByText('Paid +50')).toBeVisible();
    await checkScreen(page, testInfo, seen, `invite-friend-${look}`, 'Invite a friend');
    await noAxeFailures(page, 'invite');

    await page.goto('/dev/you/invites-admin');
    await expect(page.getByText(/Invited by Sample Muheez · joined/).first()).toBeVisible();
    await checkScreen(page, testInfo, seen, `invites-admin-${look}`, 'Invites');
    await noAxeFailures(page, 'invites-admin');
  });
}

test('INVITE-1: a friend\'s link keeps the code through to the season page', async ({ page }) => {
  await page.goto('/join/2027?friend=k7mq2rxa');
  await expect.poll(() => page.evaluate(() => window.localStorage.getItem('wmt.friend'))).toContain('"code":"K7MQ2RXA"');
});
