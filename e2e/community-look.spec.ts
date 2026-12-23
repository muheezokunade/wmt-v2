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

// COMMUNITY-LOOK (Muheez's approved boards, 22 Dec): the Family, Voice notes and Seasons tabs, with sample data and no sign-in.
// The feed, a post and New post are in rant-linkedin.spec.ts.
for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`COMMUNITY-LOOK: Family, Voice notes and Seasons in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/dev/family');
    const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(showing).toBe(look);
    else test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');

    const tab = (name: string) => page.getByRole('tablist', { name: 'Community sections' }).getByRole('tab', { name });
    await expect(tab('Family')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText('4 of 10')).toBeVisible();
    // Whoever is quiet comes first, with the one button that helps.
    const people = page.getByRole('list', { name: 'Family members' }).getByRole('listitem');
    await expect(people).toHaveCount(10);
    await expect(people.first()).toContainText('Missed yesterday');
    await expect(people.first().getByRole('link', { name: 'Voice note for Yusuf' })).toBeVisible();
    await expect(people.nth(1)).toContainText('Quiet for 2 days');
    await expect(page.getByRole('button', { name: /^Check in with / })).toHaveCount(1);
    // The box to write in stays above the tab bar, wherever the page is scrolled to.
    const box = page.getByRole('textbox', { name: 'Message to your family' });
    await expect(box).toBeInViewport();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(box).toBeInViewport();
    await page.evaluate(() => window.scrollTo(0, 0));
    await checkScreen(page, testInfo, seen, `community-family-${look}`, 'Community');
    await noAxeFailures(page, 'family');

    await page.goto('/dev/community/voices');
    await expect(tab('Voice notes')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('button', { name: 'All', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Yours' }).click();
    await expect(page.getByRole('heading', { name: 'You', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Halimah' })).toHaveCount(0);
    await page.getByRole('button', { name: 'All', exact: true }).click();
    await checkScreen(page, testInfo, seen, `community-voices-${look}`, 'Community');
    await noAxeFailures(page, 'voices');

    await page.goto('/dev/seasons');
    await expect(tab('Seasons')).toHaveAttribute('aria-selected', 'true');
    const table = page.getByRole('region', { name: 'The table' }).getByRole('listitem');
    await expect(table.last()).toContainText('You');
    await expect(page.getByRole('link', { name: 'See the whole table' })).toBeVisible();
    await checkScreen(page, testInfo, seen, `community-seasons-${look}`, 'Community');
    await noAxeFailures(page, 'seasons');
  });
}

// The Reviewer's two changes (22 Dec): a day that couldn't be loaded says so, and nothing attached is thrown away without asking.
for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`COMMUNITY-LOOK: the family's day couldn't load, and changing the kind of a rant with a photo, in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    for (const path of ['/dev/community?dayfailed', '/dev/family?dayfailed']) {
      await page.goto(path);
      const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
      if (process.env.LOOKS_ON === '1') expect(showing).toBe(look);
      else test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
      await expect(page.getByText("We couldn't load your family. Check your connection and try again.")).toBeVisible();
      await expect(page.getByText(/no ticks|on track/i)).toHaveCount(0);
      await checkScreen(page, testInfo, seen, `${path.includes('/family') ? 'family' : 'feed'}-day-failed-${look}`, 'Community');
      await noAxeFailures(page, path);
    }
    await page.goto('/dev/community/new?kind=rant');
    await page.getByLabel('Add photos', { exact: true }).setInputFiles({
      name: 'sample.png', mimeType: 'image/png',
      buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'),
    });
    await expect(page.getByText('Photo attached.')).toBeVisible();
    const win = page.getByRole('radio', { name: 'Win' });
    await page.getByText('Win', { exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'Remove what you attached?' });
    await expect(sheet).toBeVisible();
    await checkScreen(page, testInfo, seen, `new-post-remove-photo-${look}`);
    await noAxeFailures(page, 'remove what you attached');
    await sheet.getByRole('button', { name: 'Keep my rant' }).click();
    await expect(page.getByText('Photo attached.')).toBeVisible();
    await expect(win).not.toBeChecked();
    await page.getByText('Win', { exact: true }).click();
    await sheet.getByRole('button', { name: 'Remove and change' }).click();
    await expect(win).toBeChecked();
    await expect(page.getByText('Photo attached.')).toHaveCount(0);
  });
}
