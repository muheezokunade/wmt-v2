import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test } from '@playwright/test';
import { checkScreen, fixtureSession, hasFixture, signIn, watch } from './support';

// Evaluated, not added as a script tag: the page's Content-Security-Policy (AUD-07) refuses those.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

// D-20: Ask for more time (a renewal in its grace) and the owner's Extensions screen, with sample data.
test('Extensions: a member asks for more time; the owner decides, an admin only sees', async ({ page }, testInfo) => {
  const seen = watch(page);
  await page.goto('/dev/you/membership?renewal');
  await page.getByRole('button', { name: 'Ask for more time' }).click();
  await expect(page.getByLabel('Why do you need more time?', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send request' })).toBeDisabled();
  await checkScreen(page, testInfo, seen, 'membership-more-time', 'Membership');

  await page.goto('/dev/you/extensions');
  await expect(page.getByText('Halimah asks for more time')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve' })).toHaveCount(2);
  await expect(page.getByText('Last 30 days')).toBeVisible();
  await checkScreen(page, testInfo, seen, 'extensions', 'Extensions');

  await page.goto('/dev/you/extensions?admin');
  await expect(page.getByText('Only the group owner can decide.').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Approve' })).toHaveCount(0);
});

// Signed in, against the database (e2e/setup-more-time.sql): a member asks on an open donation, and still sees
// the request after coming back. Each width has its own donation.
test('D-20: a member asks for more time on a donation, and the request is kept', async ({ page }, testInfo) => {
  test.skip(!hasFixture('time'), 'No more-time test member (e2e/setup-more-time.sql did not run)');
  const seen = watch(page);
  await signIn(page, fixtureSession('time'));
  await page.goto('/today/item/d20e0000-0000-4000-8000-' + testInfo.project.name.padStart(12, '0'));
  await page.getByRole('button', { name: 'Ask for more time' }).click();
  await page.getByLabel('Why do you need more time?', { exact: true }).fill('My salary comes in on Friday.');
  await page.getByRole('button', { name: 'Send request' }).click();
  const waiting = page.getByText('You asked for more time. The owner will answer before the deadline.');
  await expect(waiting).toBeVisible();
  await page.reload();
  await expect(waiting).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ask for more time' })).toHaveCount(0);
  await checkScreen(page, testInfo, seen, 'more-time-asked', 'Donation');
});

test('D-20: the member is told the owner’s answer, and the donation shows its new date', async ({ page }, testInfo) => {
  test.skip(!hasFixture('time'), 'No more-time test member (e2e/setup-more-time.sql did not run)');
  const seen = watch(page);
  await signIn(page, fixtureSession('time'));
  await page.goto('/notifications');
  // A run that crosses midnight in Lagos finds the answer under yesterday's updates, which are folded into one line.
  const told = page.getByText('You have more time').first();
  const yesterday = page.getByRole('button', { name: /\d+ updates? from / });
  await expect(told.or(yesterday).first()).toBeVisible();
  if (!(await told.isVisible())) await yesterday.click();
  await told.click();
  await expect(page).toHaveURL(/\/today\/item\/d20e0000-0000-4000-8000-000000000001$/);
  const answer = page.getByText(/^More time given: now due .*“Thank you for asking early\.”$/);
  await expect(answer).toBeVisible();
  // The date in the answer is the date the donation is now due.
  const day = /now due \w+ (\d+) /.exec((await answer.textContent()) ?? '')?.[1];
  await expect(page.getByText(new RegExp(`proof by .*\\b${day}\\b`))).toBeVisible();
  await checkScreen(page, testInfo, seen, 'more-time-given', 'Donation');
});

// Sample data, no sign-in: every state in Plain, Dawn and Dusk, with no accessibility failure.
for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`D-20: more time screens in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    const check = async (name: string, heading: string) => {
      await checkScreen(page, testInfo, seen, `more-time-${name}-${look}`, heading);
      await page.evaluate(axe);
      expect(await page.evaluate(async () => (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: unknown }> }> }> } }).axe.run({
        // The previews stand alone, without the app's own <main>.
        rules: { region: { enabled: false }, 'landmark-one-main': { enabled: false } },
      }))
        .violations.map((v) => `${v.id}: ${JSON.stringify(v.nodes.map((n) => n.target))}`)), name).toEqual([]);
    };
    await page.goto('/dev/looks/missed/open');
    const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    // The workflow's Looks-on run sets LOOKS_ON=1, so Dawn and Dusk must really show there.
    if (process.env.LOOKS_ON === '1') expect(showing).toBe(look);
    else test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    await page.getByRole('button', { name: 'Ask for more time' }).click();
    await expect(page.getByLabel('Why do you need more time?', { exact: true })).toBeVisible();
    await check('ask', 'Donation');
    for (const [id, text] of [['asked', /^You asked for more time/], ['given', /^More time given: now due/], ['again', /^Your request for more time was declined\. Still due/]] as const) {
      await page.goto('/dev/looks/missed/' + id);
      await expect(page.getByText(text)).toBeVisible();
      await check(id, 'Donation');
    }
    await page.goto('/dev/you/extensions');
    await expect(page.getByText('Halimah asks for more time')).toBeVisible();
    await check('owner', 'Extensions');
  });
}
