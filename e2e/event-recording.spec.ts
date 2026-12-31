import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from './helpers/test';
import { checkScreen, watch } from './support';

// Evaluated, not added as a script tag: the page's Content-Security-Policy (AUD-07) refuses those.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
async function noAxeFailures(page: Page, name: string) {
  await page.evaluate(axe);
  expect(await page.evaluate(async () => (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: unknown }> }> }> } }).axe.run({
    rules: { region: { enabled: false }, 'landmark-one-main': { enabled: false } },
    // The player is YouTube's page, not ours.
    iframes: false,
  })).violations.map((v) => `${v.id}: ${JSON.stringify(v.nodes.map((n) => n.target))}`)), name).toEqual([]);
}
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

// EVENT-RECORDING (31 Dec), made-up data and nothing saved: the questions, then the recording with the way to join.
// The public pages look the same in every look, so once a size. YouTube is answered here: nothing leaves the test.
test('EVENT-RECORDING: the questions first, then the recording and the way to join', async ({ page }, testInfo) => {
  await page.route(/youtube/, (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="en"><title>Player</title><body style="background:#000">' }));
  const seen = watch(page);
  await page.goto('/dev/events/goal-setting-night-2027?ended&recording');
  await expect(page.getByRole('link', { name: 'Watch the recording' })).toHaveAttribute('href', '/events/goal-setting-night-2027/recording');

  await page.goto('/dev/events/goal-setting-night-2027/recording');
  await expect(page.getByRole('heading', { level: 1, name: 'Watch Goal-Setting Night' })).toBeVisible();
  await expect(page.locator('iframe')).toHaveCount(0);
  await page.getByRole('button', { name: 'Open the recording' }).click();
  await expect(page.getByText('Tell us if you were there.')).toBeVisible();
  await noAxeFailures(page, 'what is missing');

  await page.getByRole('radio', { name: 'I was there' }).check();
  await page.getByRole('radio', { name: 'Loved it' }).check();
  await page.getByRole('radio', { name: 'Not yet, but I want to' }).check();
  await page.getByLabel('First name').fill('Aisha');
  await page.getByLabel('Email').fill('aisha@example.com');
  expect(await fits(page)).toBe(true);
  await checkScreen(page, testInfo, seen, 'event-recording-form', 'Watch Goal-Setting Night');
  await noAxeFailures(page, 'the questions');

  await page.getByRole('button', { name: 'Open the recording' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Here you go, Aisha' })).toBeVisible();
  await expect(page.locator('iframe')).toHaveAttribute('src', /^https:\/\/www\.youtube-nocookie\.com\/embed\/AAAAAAAAAAA\?/);
  await expect(page.locator('main').getByRole('link', { name: 'Join WMT 2027' })).toHaveAttribute('href', '/join/2027');
  const summary = await page.getByRole('link', { name: 'Read the summary (PDF)' }).getAttribute('href');
  const file = await page.request.get(summary!);
  expect(file.headers()['content-type']).toContain('application/pdf');
  expect((await file.body()).subarray(0, 5).toString()).toBe('%PDF-');
  expect(await fits(page)).toBe(true);
  await checkScreen(page, testInfo, seen, 'event-recording-open', 'Here you go, Aisha');
  await noAxeFailures(page, 'the recording');
});

test('EVENT-RECORDING: a member gets the app, not Join', async ({ page }) => {
  await page.route(/youtube/, (route) => route.fulfill({ contentType: 'text/html', body: '' }));
  await page.goto('/dev/events/goal-setting-night-2027/recording?open=in');
  await expect(page.getByRole('link', { name: 'Open WMT' })).toBeVisible();
  await expect(page.locator('main').getByRole('link', { name: 'Join WMT 2027' })).toHaveCount(0);
});
