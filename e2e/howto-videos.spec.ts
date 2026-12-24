import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, watch } from './support';

// HOWTO-VIDEOS (#27, Reviewer 19 Dec): You › How-to videos, a contextual "Watch how", admin-only videos and the
// signed-out sign-in link. Sample data only; the videos come from public/howto/ and nothing plays by itself.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
// The /dev preview has no app shell, so the two landmark rules (one <main>, content in landmarks) are the app
// layout's job and are left out here; every other axe rule runs.
async function noAxeFailures(page: Page, name: string) {
  await page.evaluate(axe);
  const violations = await page.evaluate(async () => {
    const run = (window as unknown as { axe: { run: (ctx: Document, opts: object) => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: unknown }> }> }> } }).axe.run;
    return (await run(document, { rules: { 'landmark-one-main': { enabled: false }, region: { enabled: false } } }))
      .violations.map((v) => `${v.id}: ${JSON.stringify(v.nodes.map((n) => n.target))}`);
  });
  expect(violations, name).toEqual([]);
}

async function expectPlayer(page: Page, title: string, id: string) {
  const sheet = page.getByRole('dialog', { name: title });
  await expect(sheet).toBeVisible();
  const video = sheet.locator('video');
  await expect(video).toHaveAttribute('src', `/howto/${id}.mp4`);
  await expect(video).toHaveAttribute('poster', `/howto/${id}.jpg`);
  await expect(video).toHaveAttribute('preload', 'none');
  await expect(video).toHaveAttribute('playsinline', '');
  expect(await video.evaluate((v: HTMLVideoElement) => ({ autoplay: v.autoplay, paused: v.paused, controls: v.controls }))).toEqual({ autoplay: false, paused: true, controls: true });
  // What shows beside the video is dark in every look: in Dusk it was two white bars.
  expect(await video.evaluate((v) => Math.max(...getComputedStyle(v).backgroundColor.match(/\d+/g)!.slice(0, 3).map(Number)))).toBeLessThan(80);
  await expect(sheet.locator('track[kind="subtitles"][srclang="en"][default]')).toHaveAttribute('src', `/howto/${id}.vtt`);
  // The poster and the subtitles are really there (same site, allowed by the Content-Security-Policy).
  for (const ext of ['jpg', 'vtt']) expect((await page.request.get(`/howto/${id}.${ext}`)).status()).toBe(200);
  return sheet;
}

for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`HOWTO-VIDEOS: how-to screens in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);

    // You: the row near the top opens the list.
    await page.goto('/dev/you?member');
    const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(showing).toBe(look);
    else test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    await page.getByRole('link', { name: /^How-to videos/ }).click();
    await expect(page).toHaveURL(/\/dev\/you\/how-to$/);

    // A member sees six videos, no admin ones.
    await page.goto('/dev/you/how-to?member');
    const list = page.getByRole('list', { name: 'How-to videos', exact: true });
    await expect(list.getByRole('listitem')).toHaveCount(6);
    await expect(list.getByRole('button', { name: /Admin:/ })).toHaveCount(0);
    await checkScreen(page, testInfo, seen, `howto-list-${look}`, 'How-to videos');
    await noAxeFailures(page, 'list');

    // Tap one: it plays in a sheet; the back gesture closes it, and so does Escape.
    await list.getByRole('button', { name: /Your day on Today/ }).click();
    await expect(page).toHaveURL(/video=02-today/);
    await expectPlayer(page, 'Your day on Today', '02-today');
    await page.screenshot({ path: `test-results/screens/${testInfo.project.name}/howto-player-${look}.png` });
    await noAxeFailures(page, 'player');
    await page.goBack();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page).toHaveURL(/\/dev\/you\/how-to\?member$/);
    await list.getByRole('button', { name: /Setting goals/ }).click();
    await expect(page.getByRole('dialog', { name: 'Setting goals' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // An admin sees all eight, the two admin ones last under "For admins" (P-42), and the admin home has the two
    // admin videos.
    await page.goto('/dev/you/how-to?admin');
    await expect(page.getByRole('list', { name: 'How-to videos', exact: true }).getByRole('listitem')).toHaveCount(6);
    await expect(page.getByRole('list', { name: 'How-to videos for admins' }).getByRole('listitem')).toHaveCount(2);
    await page.goto('/dev/you/admin?admin');
    await page.getByRole('button', { name: 'Watch: managing members (37s)' }).click();
    await expectPlayer(page, 'Admin: managing members', '08-admin-members');
    await page.goto('/dev/you?member');
    await expect(page.getByRole('link', { name: /^How-to videos/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Watch: managing members/ })).toHaveCount(0);

    // A contextual link: the missed-day card opens "Missed a day".
    await page.goto('/dev/today?overdue&at=12:00');
    await page.getByRole('button', { name: /^Watch how \(43s\)$/ }).first().click();
    await expectPlayer(page, 'Missed a day', '04-missed-a-day');
    await page.getByRole('dialog', { name: 'Missed a day' }).getByRole('button', { name: 'Close' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(seen.pageErrors).toEqual([]);
  });
}

test('HOWTO-VIDEOS: signed out, sign-in offers the signing-in video', async ({ browser }) => {
  // A fresh context: no session, as someone who hasn't signed in yet.
  const context = await browser.newContext();
  const page = await context.newPage();
  const seen = watch(page);
  await page.goto('/signin');
  await expect(page.getByRole('button', { name: 'Watch: signing in (52s)' })).toBeVisible();
  await noAxeFailures(page, 'sign-in');
  await page.getByRole('button', { name: 'Watch: signing in (52s)' }).click();
  await expectPlayer(page, 'Signing in', '01-signing-in');
  await noAxeFailures(page, 'sign-in player');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'As salaamu alaykum' })).toBeVisible();
  expect(seen.pageErrors).toEqual([]);
  expect(seen.cspBlocked).toEqual([]);
  await context.close();
});
