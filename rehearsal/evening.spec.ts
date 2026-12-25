import { readFileSync } from 'node:fs';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { codeFromEmail } from './mail.mjs';

// EVENING (Reviewer, #830 25 Dec 06:11): what a person sees on the evening of 30 December, in a real browser at 390, while
// evening-load.mjs runs (EVE_WALK=during, at the busiest minutes), and as a guest after the event who wants to join
// (EVE_WALK=after, once the event's times have been moved into the past on this local database). Made-up people only.
const walk = JSON.parse(readFileSync('rehearsal/.evening/walk.json', 'utf8')) as {
  walker: { email: string; session: unknown }; walkGuests: string[];
};
const when = process.env.EVE_WALK ?? 'during';
const tag = process.env.EVE_TAG ?? when;

async function shot(page: Page, info: TestInfo, name: string) {
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  await info.attach(`${tag} ${name}${wide > 0 ? ` (scrolls sideways ${wide}px)` : ''}`, { body: await page.screenshot(), contentType: 'image/png' });
}
async function timedTo(page: Page, info: TestInfo, url: string, ready: () => Promise<unknown>, name: string) {
  const s = Date.now();
  await page.goto(url);
  await ready();
  const secs = ((Date.now() - s) / 1000).toFixed(1);
  console.log(`# ${tag}: ${name} ready in ${secs} s`);
  info.annotations.push({ type: 'timing', description: `${tag}: ${name} in ${secs} s` });
  await shot(page, info, name);
}

test('a member on the evening: the event page, Today, planning January, a new goal', async ({ page }, info) => {
  test.skip(when !== 'during');
  await page.addInitScript(([s, until]) => { localStorage.setItem('wmt.remember_until', until); localStorage.setItem('wmt-auth', s); },
    [JSON.stringify(walk.walker.session), String(Date.now() + 86_400_000)] as const);
  await timedTo(page, info, '/events/goal-setting-night-2027', () => expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 60_000 }), 'event page');
  await timedTo(page, info, '/today', () => expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 60_000 }), 'Today');
  await timedTo(page, info, '/goals/plan', () => expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 60_000 }), 'plan the month');
  await timedTo(page, info, '/goals/new?month=2027-01-01&from=plan', () => expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible({ timeout: 60_000 }), 'new goal');
});

test('a guest after the event who wants to join: the ended page, Join, the code, the first step', async ({ page }, info) => {
  test.skip(when !== 'after');
  const email = walk.walkGuests[0];
  await timedTo(page, info, '/events/goal-setting-night-2027', () => expect(page.getByText(/This event has ended|Registration is closed/)).toBeVisible({ timeout: 60_000 }), 'event page after the event');
  const links = await page.getByRole('link').evaluateAll((as) => as.map((a) => `${a.textContent?.trim()} → ${(a as HTMLAnchorElement).getAttribute('href')}`));
  console.log(`# after: links on the ended page: ${links.join(' | ')}`);
  const join = page.getByRole('link', { name: /join/i }).first();
  await expect(join).toBeVisible();
  await join.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Save your place' })).toBeVisible({ timeout: 30_000 });
  await shot(page, info, 'join step 1');
  await page.getByLabel('First name').fill('Guest');
  await page.getByLabel('WhatsApp number').fill('0810 000 0000');
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.locator('fieldset input[type=checkbox]').first().check();
  await page.getByRole('button', { name: 'Save my place' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Your place is saved' })).toBeVisible({ timeout: 30_000 });
  await shot(page, info, 'place saved');
  await page.getByRole('link', { name: 'Open the app' }).click();
  const asked = Date.now();
  await page.getByRole('button', { name: 'Send me a code' }).click();
  await page.getByLabel('8-digit code', { exact: true }).fill(await codeFromEmail(email, asked));
  await expect(page).toHaveURL(/\/welcome\/1$/, { timeout: 60_000 });
  await shot(page, info, 'welcome 1');
});

test('a guest who registered for the event, then signs in without saving a place', async ({ page }, info) => {
  test.skip(when !== 'after');
  const email = walk.walkGuests[1];
  await page.goto('/signin');
  await page.getByLabel('Email').fill(email);
  const asked = Date.now();
  await page.getByRole('button', { name: 'Send me a code' }).click();
  await page.getByLabel('8-digit code', { exact: true }).fill(await codeFromEmail(email, asked));
  await expect(page.getByRole('heading', { level: 1, name: "You're signed in" })).toBeVisible({ timeout: 60_000 });
  await shot(page, info, 'signed in, no membership');
  await page.getByRole('button', { name: 'Join WMT 2027' }).click();
  await page.waitForTimeout(3_000);
  console.log(`# after: tapping Join WMT 2027 with no saved place leads to ${new URL(page.url()).pathname}`);
  await shot(page, info, 'after tapping Join WMT 2027');
});
