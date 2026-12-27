import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';

// JOIN-SWITCH (Muheez, 22 Dec): sign-ups open on 26 December (Muheez, 24 Dec; was the 29th, and before that launch, 30 December). ?closed (previews only) shows every page as it is
// until then. Made-up event, no sign-in.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

async function check(page: Page, project: string, name: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${name}: no sideways scrolling`).toBeLessThanOrEqual(0);
  await page.evaluate(axe);
  expect(await page.evaluate(async () => (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: unknown }> }> }> } }).axe.run({
    rules: { region: { enabled: false }, 'landmark-one-main': { enabled: false } },
  })).violations.map((v) => `${v.id}: ${JSON.stringify(v.nodes.map((n) => n.target))}`)), name).toEqual([]);
  await page.screenshot({ path: `test-results/screens/${project}/${name}.png` });
}

for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`JOIN-SWITCH: closed on the public pages, sign-in, Invite a friend and the owner's switch in ${look}`, async ({ page }, testInfo) => {
    const project = testInfo.project.name;
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.route('**/rest/v1/rpc/public_events', (route) => route.fulfill({ json: [{
      key: 'goal-setting-night-2027', title: 'Goal-Setting Night', subline: '', starts_at: '2026-12-30T19:30:00Z', ends_at: '2026-12-30T21:30:00Z',
    }] }));

    await page.goto('/join/2027?closed&friend=k7mq2rxa');
    await expect(page.getByRole('heading', { level: 1, name: /^Sign-ups open/ })).toBeVisible();
    // The old app stopped taking sign-ups at 12:00 Lagos on 27 December (oldSignUpOpen), so its link is gone for good.
    await expect(page.getByRole('link', { name: 'Sign up today' })).toHaveCount(0);
    await expect(page.getByRole('textbox')).toHaveCount(0);
    await expect(page.getByText(/friend’s invite is saved/)).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.localStorage.getItem('wmt.friend'))).toContain('"code":"K7MQ2RXA"');
    await check(page, project, `join-closed-${look}`);

    await page.goto('/?closed');
    await expect(page.getByRole('link', { name: /^(Opens 26 Dec(ember)?|Opening soon)$/ }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: /Join WMT/ })).toHaveCount(0);
    await check(page, project, `home-closed-${look}`);

    await page.goto('/signin?closed');
    await expect(page.getByRole('link', { name: /^Sign-ups open/ })).toHaveAttribute('href', '/join/2027');

    await page.goto('/dev/you/invite?closed');
    await expect(page.getByText(/Your link will be here then/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Copy link' })).toHaveCount(0);
    await check(page, project, `invite-closed-${look}`);

    await page.goto('/dev/admin-sign-ups');
    await page.getByRole('button', { name: 'Open sign-ups' }).click();
    await expect(page.getByRole('dialog', { name: 'Open sign-ups?' })).toBeVisible();
    await check(page, project, `sign-ups-ask-${look}`);
    await page.getByRole('dialog').getByRole('button', { name: 'Open sign-ups' }).click();
    await expect(page.getByRole('heading', { name: 'Sign-ups are open' })).toBeVisible();
  });
}
