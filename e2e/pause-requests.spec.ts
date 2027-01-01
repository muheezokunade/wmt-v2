import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from './helpers/test';
import { checkScreen, watch } from './support';

// Evaluated, not added as a script tag: the page's Content-Security-Policy (AUD-07) refuses those.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

async function noAxeFailures(page: Page, name: string) {
  await page.evaluate(axe);
  expect(await page.evaluate(async () => (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string; nodes: Array<{ target: unknown }> }> }> } }).axe.run({
    // The previews stand alone, without the app's own <main>.
    rules: { region: { enabled: false }, 'landmark-one-main': { enabled: false } },
  })).violations.map((v) => `${v.id}: ${JSON.stringify(v.nodes.map((n) => n.target))}`)), name).toEqual([]);
}

// PAUSE-REQUEST (#27, Reviewer 21 Dec): asking for a pause, the admins' list, and a paused action on Today,
// with sample data and no sign-in, in each look at 390, 820 and 1440.
for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`PAUSE-REQUEST: request a pause, decide it, and a paused action on Today in ${look}`, async ({ page }, testInfo) => {
    test.slow();
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);

    // ?booked (PAUSE-FOLLOWUPS): also a pause she booked herself before pauses needed an admin.
    await page.goto('/dev/you/pause?booked');
    const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(showing).toBe(look);
    else test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    await expect(page.getByText('WAITING FOR AN ADMIN')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Already booked' })).toBeVisible();
    // UX Auditor (22 Dec): cancelling a pause asks first.
    await page.getByRole('button', { name: 'Cancel the pause' }).click();
    const ask = page.getByRole('dialog', { name: 'Cancel this pause?' });
    await expect(ask.getByText(/^To pause again, you’ll need to ask an admin\./)).toBeVisible();
    await page.screenshot({ path: `test-results/screens/${testInfo.project.name}/pause-cancel-ask-${look}.png` });
    await ask.getByRole('button', { name: 'Keep it' }).click();
    await expect(ask).toHaveCount(0);
    await expect(page.getByText(/Admin's note: “Leave days suit this better/)).toBeVisible();
    await expect(page.getByText("Until an admin approves, your actions count as normal. If it isn't approved before the start day, that day counts.")).toBeVisible();
    const send = page.getByRole('button', { name: 'Send request' });
    await expect(send).toBeDisabled();
    await page.getByRole('radio', { name: 'Some actions' }).click();
    await page.getByRole('group', { name: 'Get fit' }).getByRole('button', { name: 'Gym session' }).click();
    await expect(page.getByRole('group', { name: 'Get fit' }).getByRole('button', { name: 'Gym session' })).toHaveAttribute('aria-pressed', 'true');
    await page.getByLabel('Reason').fill('Recovering from a sprained ankle this week.');
    await expect(send).toBeEnabled();
    await checkScreen(page, testInfo, seen, `pause-request-${look}`, 'Request a pause');
    await noAxeFailures(page, 'request a pause');

    await page.goto('/dev/you/pause-requests');
    const halimah = page.getByRole('region', { name: 'Halimah: pause request' });
    await expect(halimah.getByText('Halimah asks to pause · Al-Noor')).toBeVisible();
    await expect(halimah.getByText(/Last 90 days: paused none · 1 leave day · 0 pardons · 1 missed day/)).toBeVisible();
    await expect(halimah.getByRole('button', { name: "Don't approve" })).toBeDisabled();
    await halimah.getByLabel('Note to Halimah (needed if you don\'t approve)').fill('Take care of her.');
    await expect(halimah.getByRole('button', { name: "Don't approve" })).toBeEnabled();
    await expect(page.getByRole('region', { name: 'Pause a member' }).getByRole('button', { name: 'Pause them' })).toBeDisabled();
    // CHANGE-REQUEST: the screen is now Requests (pauses and action changes).
    await checkScreen(page, testInfo, seen, `pause-requests-admin-${look}`, 'Requests');
    await noAxeFailures(page, 'pause requests for admins');

    // FIND-MEMBER: a few letters find them, by keyboard alone, and nothing stands out past the card.
    await page.goto('/dev/you/pause-requests?find');
    const card = page.getByRole('region', { name: 'Pause a member' });
    await card.getByLabel('Find a member').focus();
    await page.keyboard.type('zainab');
    await expect(card.getByRole('status')).toHaveText('2 members');
    await expect(card.getByRole('list', { name: 'Members found' }).getByRole('button')).toHaveText(['Zainab · Sabr · joined Dec 2026', 'Zaynab · Al-Noor · joined Nov 2026']);
    await checkScreen(page, testInfo, seen, `pause-find-${look}`, 'Requests');
    await noAxeFailures(page, 'finding a member');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect(card.getByRole('group', { name: 'Member' })).toContainText('Zaynab · Al-Noor · joined Nov 2026');
    await expect(card.getByRole('button', { name: 'Change' })).toBeFocused();
    const [edge, field] = await Promise.all([card.boundingBox(), card.getByLabel('Starts').boundingBox()]);
    expect(field!.x + field!.width).toBeLessThanOrEqual(edge!.x + edge!.width);
    await checkScreen(page, testInfo, seen, `pause-chosen-${look}`, 'Requests');
    await noAxeFailures(page, 'a member chosen');

    await page.goto('/dev/you?admin');
    await expect(page.getByRole('link', { name: /^Admin tools/ })).toContainText('9 waiting'); // the queues are on the admin home, and two members with no buddy (790000)

    await page.goto('/dev/today?paused');
    const paused = page.getByRole('region', { name: 'Paused today' });
    await expect(paused.getByText('Gym session')).toBeVisible();
    await expect(paused.getByText('An admin approved this pause. These don’t count today.')).toBeVisible();
    await expect(paused.getByRole('checkbox')).toHaveCount(0);
    await noAxeFailures(page, 'today with a paused action');
  });
}
