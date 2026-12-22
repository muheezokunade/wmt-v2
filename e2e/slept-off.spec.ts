import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, hasMember, signIn, watch } from './support';

// Loaded with page.evaluate, not addScriptTag: an inserted inline script is refused by the
// Content-Security-Policy (AUD-07), and the page should keep running under it.
const axeSource = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const LOOKS = ['plain', 'dawn', 'dusk'] as const;
/** The preview's missed day is yesterday (UTC), as /dev/today seeds it. */
const yesterday = () => new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);

async function pick(page: Page, look: (typeof LOOKS)[number]) {
  await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
}

/** A build without Looks (VITE_LOOKS off) shows Plain whatever is chosen; then only Plain is new. */
async function shown(page: Page): Promise<string> {
  return (await page.locator('html').getAttribute('data-look')) ?? 'plain';
}

async function noContrastFailures(page: Page) {
  await page.evaluate(axeSource);
  const violations = await page.evaluate(async () =>
    (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string }> }> } }).axe.run({ runOnly: ['color-contrast'] })).violations.map((v) => v.id));
  expect(violations).toEqual([]);
}

// D-21 "I slept off" with sample data (no sign-in), at 390, 820 and 1440, in Plain, Dawn and Dusk:
// the card's button, the honesty question, the reopened day and the admin list.
for (const look of LOOKS) {
  test(`D-21: I slept off screens in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await pick(page, look);
    await page.goto('/dev/today?overdue&slept');
    const look_ = await shown(page);
    // The workflow's Looks-on run sets SLEPT_OFF_LOOKS=1, so Dawn and Dusk must really show there.
    if (process.env.SLEPT_OFF_LOOKS === '1') expect(look_).toBe(look);
    else test.skip(look !== 'plain' && look_ !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');

    await page.getByRole('button', { name: 'I slept off' }).click();
    const sheet = page.getByRole('dialog', { name: 'Did you genuinely sleep off?' });
    await expect(sheet).toContainText('Allaah is witness to what you say.');
    await expect(sheet.getByRole('button', { name: 'Yes, I genuinely slept off' })).toBeVisible();
    await checkScreen(page, testInfo, seen, `slept-off-sheet-${look}`, 'Today');
    await noContrastFailures(page);
    await sheet.getByRole('button', { name: 'Cancel' }).click();
    await expect(sheet).toHaveCount(0);

    await page.goto(`/dev/today/slept-off/${yesterday()}`);
    await expect(page.getByText('2 of 5 done · 40%', { exact: false })).toBeVisible();
    await expect(page.getByRole('checkbox', { name: /Morning adhkar/ })).toHaveAttribute('aria-checked', 'false');
    await checkScreen(page, testInfo, seen, `slept-off-day-${look}`, 'I slept off');
    await noContrastFailures(page);

    await page.goto('/dev/you/slept-off');
    await expect(page.getByText(/Halimah · /)).toBeVisible();
    await checkScreen(page, testInfo, seen, `slept-off-admin-${look}`, 'I slept off');
    await noContrastFailures(page);
    expect(seen.pageErrors).toEqual([]);
  });
}

// Signed in, against the database: e2e/setup-slept-off.sql gives the test member a missed day
// three days ago with nothing owed for it. Leave and grace offers "I slept off", the honesty
// question spends it, and the reopened day takes a tick. Once a month: a second run in the same
// month finds it spent and checks that instead.
test('D-21: use I slept off on a missed day and tick it', async ({ page }, testInfo) => {
  test.skip(!hasMember(), 'needs the test member');
  test.skip(testInfo.project.name !== '390', 'runs once: it spends the test member\'s voucher');
  const seen = watch(page);
  await signIn(page);
  await page.goto('/you/grace');
  await expect(page.getByRole('heading', { name: 'Recent' })).toBeVisible();
  // FLAKY (22 Dec): "I slept off" comes from its own read, after Recent. Wait for it (its rule row), or a run that
  // looked too early took the "already spent" path and then found the button (run 50937701820).
  await expect(page.getByRole('button', { name: /^I slept off\s*Once a month/ })).toBeVisible();
  const offer = page.getByRole('button', { name: 'I slept off', exact: true });
  if (!(await offer.first().isVisible().catch(() => false))) {
    // Already spent this month (an earlier run): the button is gone and history says so.
    await expect(offer).toHaveCount(0);
    return;
  }
  await offer.first().click();
  await page.getByRole('button', { name: 'Yes, I genuinely slept off' }).click();
  await expect(page).toHaveURL(/\/today\/slept-off\/\d{4}-\d{2}-\d{2}$/);
  await expect(page.getByRole('heading', { name: 'I slept off' })).toBeVisible();
  await checkScreen(page, testInfo, seen, 'slept-off-member-day', 'I slept off');
  const first = page.getByRole('checkbox').first();
  if (await first.count()) {
    const before = await first.getAttribute('aria-checked');
    await first.click();
    await page.getByRole('dialog').getByRole('button', { name: before === 'true' ? 'Yes, uncheck it' : 'Yes, Alhamdulillah' }).click();
    await expect(first).toHaveAttribute('aria-checked', before === 'true' ? 'false' : 'true');
  }
  await page.goto('/you/grace');
  // Its state read first, so "none" means spent and not "not loaded yet".
  await expect(page.getByRole('button', { name: /^I slept off\s*Once a month/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'I slept off', exact: true })).toHaveCount(0);
  expect(seen.pageErrors).toEqual([]);
});
