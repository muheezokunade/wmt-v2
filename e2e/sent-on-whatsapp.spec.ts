import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, watch } from './support';

// D-05c "I sent it on WhatsApp", with sample data (no sign-in), at 390, 820 and 1440, in Plain, Dawn and Dusk: the two
// ways to send, the question, the two waiting screens and the admin's queue. The rules are in d05c_whatsapp.test.sql.
// Evaluated, not added as a script tag: the page's Content-Security-Policy (AUD-07) refuses those.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

async function noViolations(page: Page) {
  await page.evaluate(axe);
  const violations = await page.evaluate(async () =>
    (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string }> }> } }).axe.run({ runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] })).violations.map((v) => v.id));
  expect(violations).toEqual([]);
}

for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`D-05c: sent on WhatsApp screens in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/dev/looks/missed/note');
    const shown = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    // The workflow's Looks-on run sets LOOKS_ON=1, so Dawn and Dusk must really show there.
    if (process.env.LOOKS_ON === '1') expect(shown).toBe(look);
    else test.skip(look !== 'plain' && shown !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');

    await expect(page.getByRole('button', { name: 'I sent it on WhatsApp' })).toBeVisible(); // N-23: no "Record here" heading
    await checkScreen(page, testInfo, seen, `whatsapp-two-ways-${look}`, 'Voice note');
    await noViolations(page);
    await page.getByRole('button', { name: 'I sent it on WhatsApp' }).click();
    const sheet = page.getByRole('dialog', { name: 'Sent on WhatsApp?' });
    await expect(sheet).toContainText("Confirm you've sent your voice note in the WMT WhatsApp group.");
    await checkScreen(page, testInfo, seen, `whatsapp-question-${look}`, 'Voice note');
    await noViolations(page);
    await page.waitForTimeout(600); // as a person would: a quicker second tap on the same spot is ignored (lib/secondTap.ts)
    await sheet.getByRole('button', { name: 'Cancel' }).click();
    await expect(sheet).toHaveCount(0);

    await page.goto('/dev/looks/missed/whatsapp');
    await expect(page.getByText('Waiting for admin check')).toBeVisible();
    await expect(page.getByText(/This note doesn't pause your ticking while an admin checks it/)).toBeVisible();
    await noViolations(page);
    await page.goto('/dev/looks/missed/whatsapp-overdue');
    await expect(page.getByText(/This note doesn't pause your ticking while an admin checks it/)).toBeVisible();
    await checkScreen(page, testInfo, seen, `whatsapp-waiting-${look}`, 'Voice note');
    await noViolations(page);

    await page.goto('/dev/you/missed-days?whatsapp');
    await page.getByRole('button', { name: /Sent on WhatsApp: check the group/ }).click();
    const detail = page.getByRole('region', { name: 'Item to confirm' });
    await expect(detail).toContainText("This note doesn't pause Maryam's ticking while you check.");
    await expect(detail.getByRole('button', { name: 'Confirm', exact: true })).toBeVisible();
    await checkScreen(page, testInfo, seen, `whatsapp-admin-${look}`, 'Missed days');
    expect(seen.pageErrors).toEqual([]);
  });
}
