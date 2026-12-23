import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, watch } from './support';

const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
/** The preview stands without the app's own <main>, so not the two rules about that. */
async function noAxeFailures(page: Page, name: string) {
  await page.evaluate(axe);
  expect(await page.evaluate(async () => (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: unknown }> }> }> } }).axe.run({ rules: { region: { enabled: false }, 'landmark-one-main': { enabled: false } } })).violations.map((v) => `${v.id}: ${JSON.stringify(v.nodes.map((n) => n.target))}`)), name).toEqual([]);
}

// SPACES-EXIT, made-up data and no sign-in: switching groups and leaving one.
for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`SPACES-EXIT: switch groups and leave one, in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    let answer: object = { why: null, until: '2027-03-20T09:00:00Z' };
    await page.route('**/rest/v1/rpc/leaving_space', (route) => route.fulfill({ status: 200, json: answer, headers: cors }));
    await page.goto('/dev/you?groups');
    await expect(page.getByRole('heading', { name: 'You', exact: true })).toBeVisible();
    const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(showing).toBe(look);
    else test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    const name = page.getByRole('button', { name: 'We Move Tomorrow. Switch group' });
    expect((await name.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await checkScreen(page, testInfo, seen, `groups-you-${look}`, 'You');
    await name.click();
    await expect(page.getByRole('dialog', { name: 'Your groups' }).getByRole('button', { name: 'Ramadan Circle' })).toBeVisible();
    await checkScreen(page, testInfo, seen, `groups-switch-${look}`, 'You');
    await noAxeFailures(page, 'switch');
    const bell = () => page.locator('header').getByRole('link', { name: /notif|inbox/i }).first().boundingBox();
    const onYou = (await bell())!.y;
    await page.goto('/dev/today?groups');
    await expect(page.getByRole('button', { name: 'We Move Tomorrow. Switch group' })).toBeVisible();
    // The bell stays where it was: the name goes under the title and doesn't push it down.
    expect((await bell())!.y).toBe(onYou);
    await checkScreen(page, testInfo, seen, `groups-today-${look}`, 'Today');
    await page.goto('/dev/you');
    await expect(page.getByRole('heading', { name: 'You', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /Switch group/ })).toHaveCount(0);

    await page.goto('/dev/you/settings');
    await page.getByRole('button', { name: 'Leave Ramadan Circle' }).click();
    await expect(page.getByText(/You’ve paid up to 19 March 2027/)).toBeVisible();
    await checkScreen(page, testInfo, seen, `groups-leave-${look}`, 'Settings');
    await noAxeFailures(page, 'leave');
    // Stay is the strong one and comes first, as on Cancel membership.
    const stay = page.getByRole('dialog').getByRole('button', { name: 'Stay' });
    const leave = page.getByRole('dialog').getByRole('button', { name: /^Leave/ });
    expect((await stay.boundingBox())!.y).toBeLessThan((await leave.boundingBox())!.y);
    expect((await leave.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await page.getByRole('button', { name: 'Stay' }).click();
    answer = { why: 'payment_in_progress', until: null };
    await page.getByRole('button', { name: 'Leave Ramadan Circle' }).click();
    await expect(page.getByText(/still going through/)).toBeVisible();
    await expect(page.getByRole('dialog').getByRole('button', { name: /^Leave/ })).toHaveCount(0);

    // Closing one, and its page once it's closed.
    await page.goto('/dev/you/space');
    const close = page.getByRole('button', { name: 'Close this group' });
    await expect(close).toBeVisible();
    expect((await close.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await close.click();
    await expect(page.getByRole('dialog', { name: 'Close Sample Circle?' })).toBeVisible();
    await checkScreen(page, testInfo, seen, `groups-close-${look}`, 'Group settings');
    await noAxeFailures(page, 'close');
    for (const [who, what] of [['owner&byowner&others', 'Open it again'], ['byowner&others', 'See if it’s open']] as const) {
      await page.goto(`/dev/paused-space?${who}`);
      await expect(page.getByRole('heading', { name: 'Sample Circle is closed for now' })).toBeVisible();
      await expect(page.getByRole('button', { name: what })).toBeVisible();
      await checkScreen(page, testInfo, seen, `groups-closed-${who.startsWith('owner') ? 'owner' : 'member'}-${look}`);
      await noAxeFailures(page, who);
    }
  });
}
