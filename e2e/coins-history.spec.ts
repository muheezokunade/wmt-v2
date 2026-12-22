import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, watch } from './support';

// COINS-HISTORY (Reviewer, 22 Dec; UX Auditor's findings under You): History, Medals and certificates, a certificate,
// How-to videos and the coin shop, at 390 in Plain, Dawn and Dusk, made-up data only. The 820 and 1440 pictures are
// in the PR.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
// The /dev previews have no app shell, so the two landmark rules are the app layout's job; every other rule runs.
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
  test(`COINS-HISTORY in ${look}`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== '390', 'phone width');
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);

    // M-46, N-82, N-83, P-39: what the hero counts, days not counted, today ringed, a legend for every state.
    await page.goto('/dev/you/history?member');
    const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(showing).toBe(look);
    else test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    await expect(page.getByRole('region', { name: 'ON TRACK' })).toContainText('days counted, since');
    const dec = page.getByRole('list', { name: 'December 2026' });
    await expect(dec.getByRole('listitem', { name: '20 December 2026: not counted' })).toBeVisible();
    await expect(dec.getByRole('listitem', { name: '22 December 2026: today, still open' })).toHaveAttribute('aria-current', 'date');
    await expect(page.getByRole('list', { name: 'What the colours mean' }).getByRole('listitem')).toHaveCount(7);
    await checkScreen(page, testInfo, seen, `coins-history-${look}`, 'History and insights');
    await noAxeFailures(page, 'history');

    // N-86, N-87, N-104: earned rows with their medal and a way in; the rest with the same progress words as Medals.
    await page.goto('/dev/you/certificates?member');
    await expect(page.getByRole('link', { name: /Yellow belt.*View certificate/ })).toBeVisible();
    await expect(page.getByText(/WMT-DEV-C1/)).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Still to earn' }).getByText('0 of 100 days in a row')).toBeVisible();
    await checkScreen(page, testInfo, seen, `coins-certificates-${look}`, 'Medals and certificates');
    await noAxeFailures(page, 'certificates');
    await page.goto('/dev/you/certificates?zero&member');
    await expect(page.getByLabel('Next certificate: Yellow belt, not earned yet')).toContainText('NEXT CERTIFICATE');
    await noAxeFailures(page, 'certificates-zero');

    // N-102, N-103: the picture she shares, the code once, Share or Save then a quiet Print.
    await page.goto('/dev/you/certificates/c1?member');
    await expect(page.getByRole('img', { name: /^Certificate: Yellow belt, for / })).toBeVisible();
    await expect(page.getByText('Earned 12 October 2026')).toBeVisible();
    await checkScreen(page, testInfo, seen, `coins-certificate-${look}`, 'Yellow belt');
    await noAxeFailures(page, 'certificate');

    // N-81, P-42: rows that read as videos; the admin ones under their own heading.
    await page.goto('/dev/you/how-to?admin');
    await expect(page.getByRole('heading', { name: 'For admins' })).toBeVisible();
    await expect(page.getByRole('list', { name: 'How-to videos for admins' }).getByRole('button', { name: /^The daily round/ })).toBeVisible();
    await checkScreen(page, testInfo, seen, `coins-howto-${look}`, 'How-to videos');
    await noAxeFailures(page, 'how-to');

    // N-84, N-101: how coins are earned, above five named lines and a Show more button.
    await page.goto('/dev/you/shop?member');
    const earn = page.getByRole('region', { name: 'How you earn coins' });
    const ledger = page.getByRole('region', { name: 'Earned and spent' });
    await expect(ledger.getByRole('listitem')).toHaveCount(5);
    await expect(ledger.getByRole('button', { name: 'Show more' })).toBeVisible();
    expect((await earn.boundingBox())!.y).toBeLessThan((await ledger.boundingBox())!.y);
    await expect(ledger).not.toContainText(/Coins earned|Daily check-in|Bail-out/);
    await checkScreen(page, testInfo, seen, `coins-shop-${look}`, 'Coin shop');
    await noAxeFailures(page, 'shop');
  });
}
