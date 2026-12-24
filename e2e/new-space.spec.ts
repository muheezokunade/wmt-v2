import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, fixtureSession, hasFixture, signIn, watch } from './support';

// Evaluated, not added as a script tag: the page's Content-Security-Policy (AUD-07) refuses those.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

async function noAxeFailures(page: Page, name: string) {
  await page.evaluate(axe);
  expect(await page.evaluate(async () => (await (window as unknown as { axe: { run: () => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: unknown }> }> }> } }).axe.run()).violations.map((v) => `${v.id}: ${JSON.stringify(v.nodes.map((n) => n.target))}`)), name).toEqual([]);
}

// MT-01, made-up data and no sign-in: every step at 390, 820 and 1440, in Plain, Dawn and Dusk.
for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`MT-01: start a Space screens in ${look}`, async ({ page }, testInfo) => {
    test.slow();
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    const check = async (name: string, heading: string | RegExp) => {
      await checkScreen(page, testInfo, seen, `new-space-${name}-${look}`, heading);
      await noAxeFailures(page, name);
    };
    await page.goto('/dev/new-space');
    const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(showing).toBe(look);
    else test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    await expect(page.getByRole('button', { name: 'Next' })).toBeDisabled();
    await page.getByRole('textbox', { name: 'Group name' }).fill('a');
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.getByText('Give it a name of 3 to 60 letters.')).toBeVisible();
    await check('1-name', 'Name your group');
    await page.getByRole('textbox', { name: 'Group name' }).fill('Sample Circle');
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.getByText(/donation/i)).toHaveCount(0);
    await check('2-rules', 'Set the rules');
    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByText('Paid', { exact: true }).click();
    await page.getByLabel('Price a month (₦)').fill('3000');
    await check('3-price', 'Set the price');
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.getByText('₦3,000 a month, once approved')).toBeVisible();
    await check('4-invite', 'Invite your people');
    await page.getByRole('button', { name: 'Make my group' }).click();
    await expect(page.getByLabel('Invite link')).toHaveValue(/\/invite\/SampleInviteCode$/);
    await check('5-ready', 'Sample Circle is ready');
  });
}

// Signed in, against the database (e2e/setup-new-space.sql): someone with no Space makes one, and is in it.
test('MT-01: someone with no Space starts one', async ({ page }, testInfo) => {
  test.skip(!hasFixture('space'), 'needs the local test member with no Space (e2e/setup-new-space.sql)');
  test.skip(testInfo.project.name !== '390', 'runs once: after it, they have a Space');
  const seen = watch(page);
  await signIn(page, fixtureSession('space'));
  await page.addInitScript(() => addEventListener('pointerdown', (e) => console.log('TAP', Math.round(e.timeStamp), Math.round(e.clientX), Math.round(e.clientY), (e.target as Element).textContent?.slice(0, 20)), true));
  page.on('console', (m) => { if (m.text().startsWith('TAP')) console.log(m.text()); });
  await page.goto('/today');
  await page.getByRole('button', { name: 'Start your own group' }).click();
  await page.getByRole('textbox', { name: 'Group name' }).fill('We Move Tomorrow 2');
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Make my group' }).click();
  await expect(page.getByRole('alert')).toHaveText(/too close to We Move Tomorrow’s/);
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('textbox', { name: 'Group name' }).fill('Sample Circle');
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Make my group' }).click();
  await expect(page.getByRole('heading', { name: 'Sample Circle is ready' })).toBeVisible();
  const link = await page.getByLabel('Invite link').inputValue();
  await checkScreen(page, testInfo, seen, 'new-space-made', 'Sample Circle is ready');
  await page.getByRole('button', { name: 'Open Sample Circle' }).click();
  // The new Space's own first days, or its Today: either way they're in, not at "you're not in a Space".
  await expect(page).not.toHaveURL(/spaces\/new/);
  await expect(page.locator('h1').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start your own group' })).toHaveCount(0);
  await checkScreen(page, testInfo, seen, 'new-space-opened');
  // The link it gave is a real one.
  await page.goto(new URL(link).pathname);
  await expect(page).not.toHaveURL(/invite/);
});
