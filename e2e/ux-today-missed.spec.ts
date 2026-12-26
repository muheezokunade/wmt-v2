import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, watch } from './support';

// UX-TODAY, missed-day screens (M-27, N-23, N-24, N-30): the day it's due and how long is left, what to say before
// the recorder, who will hear it right above the button, and coins with her balance. Sample data, 390, three looks.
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
  test(`UX-TODAY: missed-day screens in ${look}`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== '390', 'phone width');
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/dev/today/item/dev-reflection');
    const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(showing).toBe(look);
    else test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    await expect(page.getByText(/voice note · (?:was )?due (today|tomorrow|\w{3} \d+ \w{3}), \d/)).toBeVisible();
    // NOTES-ON-WHATSAPP: what to cover, then "I sent it on WhatsApp", and no recorder.
    const prompts = await page.getByRole('heading', { name: 'Five things to cover' }).boundingBox();
    const sent = await page.getByRole('button', { name: 'I sent it on WhatsApp' }).boundingBox();
    expect(prompts!.y).toBeLessThan(sent!.y);
    await expect(page.getByRole('button', { name: 'Start recording' })).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Or pay with coins' })).toContainText(/You have \d+/);
    await checkScreen(page, testInfo, seen, `ux-today-note-${look}`, 'Voice note');
    await noAxeFailures(page, 'note');
    await page.goto('/dev/today/item/dev-donation');
    await expect(page.getByText(/proof by .+, \d+:\d\d[ap]m/)).toBeVisible();
    await checkScreen(page, testInfo, seen, `ux-today-donation-${look}`, 'Donation');
    await noAxeFailures(page, 'donation');
  });
}
