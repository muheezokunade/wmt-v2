import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from './helpers/test';
import { checkScreen, watch } from './support';

// M-64, N-113, N-114, N-115, N-123, P-43 and P-45, with sample data (no sign-in), at 390, 820 and 1440, in Plain,
// Dawn and Dusk: Missed days, Extensions and Slept-off days for admins.
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

async function noViolations(page: Page) {
  await page.evaluate(axe);
  const violations = await page.evaluate(async () =>
    (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string }> }> } }).axe.run({ runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] })).violations.map((v) => v.id));
  expect(violations).toEqual([]);
}

for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`M-64: the admin's day pages in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    const phone = (page.viewportSize()?.width ?? 0) < 1024;
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/dev/you/missed-days');
    const shown = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(shown).toBe(look);
    else test.skip(look !== 'plain' && shown !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    const item = page.getByRole('region', { name: 'Item to confirm' });
    const donation = page.getByRole('button', { name: /Donation ₦5,000/ });
    if (phone) await expect(item).toBeHidden();
    else await expect(item).toBeVisible();
    await page.getByRole('button', { name: /^All / }).click();
    await checkScreen(page, testInfo, seen, `missed-list-${look}`, 'Missed days');
    await noViolations(page);

    // CLEAR-OWED: Clear beside the name, a comfortable tap, asking first.
    const clear = page.getByRole('button', { name: /^Clear \w{3} \d+ \w{3} for / }).first();
    await clear.scrollIntoViewIfNeeded();
    expect((await clear.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await clear.click();
    await expect(page.getByRole('dialog', { name: /^Clear .+\?$/ })).toBeVisible();
    await checkScreen(page, testInfo, seen, `missed-clear-${look}`, 'Missed days');
    await noViolations(page);
    await page.getByRole('button', { name: 'Not now' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();

    await page.waitForTimeout(600); // as a person would: a quicker second tap on the same spot is ignored (lib/secondTap.ts)
    // The item opens in view, not far below the list, and Back returns to the same place.
    await donation.scrollIntoViewIfNeeded();
    const before = await page.evaluate(() => window.scrollY);
    await donation.click();
    await expect(item.getByRole('img', { name: 'The donation proof' })).toBeVisible();
    await expect(item.getByText('Tap to enlarge')).toBeVisible();
    await expect(item.getByText(/^Missed /)).toBeInViewport();
    await checkScreen(page, testInfo, seen, `missed-item-${look}`, 'Missed days');
    await noViolations(page);
    if (phone) {
      await expect(donation).toBeHidden();
      await expect(page.getByText('Undo a missed day')).toBeHidden(); // the item is a page of its own
      await item.getByRole('button', { name: 'Back to the list' }).click();
      await expect(item).toBeHidden();
      await expect(donation).toBeVisible();
      expect(Math.abs((await page.evaluate(() => window.scrollY)) - before)).toBeLessThan(4);
      await donation.click();
      await page.goBack(); // the phone's own Back does the same
      await expect(donation).toBeVisible();
      await donation.click();
      await page.getByRole('button', { name: 'Back', exact: true }).click(); // and the arrow at the top
      await expect(donation).toBeVisible();
    } else {
      await expect(donation).toBeVisible();
      await expect(item.getByRole('button', { name: 'Back to the list' })).toBeHidden();
    }

    await page.goto('/dev/you/missed-days?noproof');
    await page.getByRole('button', { name: /Donation ₦5,000/ }).click();
    await expect(item.getByRole('button', { name: 'Try again' })).toBeVisible();
    await checkScreen(page, testInfo, seen, `missed-noproof-${look}`, 'Missed days');

    await page.goto('/dev/you/extensions');
    await checkScreen(page, testInfo, seen, `extensions-${look}`, 'Extensions');
    await noViolations(page);
    const approve = await page.getByRole('button', { name: 'Approve' }).first().boundingBox();
    const decline = await page.getByRole('button', { name: 'Decline' }).first().boundingBox();
    expect(decline!.x - (approve!.x + approve!.width)).toBeGreaterThanOrEqual(16);
    expect(approve!.width).toBeGreaterThan(decline!.width * 2);
    await page.getByRole('button', { name: 'Decline' }).first().click();
    await expect(page.getByLabel('Tell Halimah why')).toBeVisible();
    await checkScreen(page, testInfo, seen, `extensions-decline-${look}`, 'Extensions');
    await noViolations(page);

    await page.goto('/dev/you/slept-off');
    await expect(page.getByText(/Halimah reopened/)).toBeVisible();
    await checkScreen(page, testInfo, seen, `slept-off-days-${look}`, 'Slept-off days');
    await noViolations(page);
    expect(seen.pageErrors).toEqual([]);
  });
}

// Muheez, 2 Jan: "the confirmed and the cleared ones in tabs of their own".
for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`MISSED-TABS: to do, confirmed and cleared in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);
    await page.goto('/dev/you/missed-days');
    const shown = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(shown).toBe(look);
    else test.skip(look !== 'plain' && shown !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    const tab = (name: RegExp) => page.getByRole('radio', { name });
    await expect(tab(/^To do 3$/)).toBeChecked();
    for (const [name, words] of [[/^Confirmed 4$/, /^Confirmed \w{3} \d/], [/^Cleared 5$/, /^Cleared by an admin \w{3} \d/]] as const) {
      await tab(name).click();
      expect((await tab(name).boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await expect(page.getByText(words).first()).toBeVisible();
      await expect(page.getByRole('region', { name: 'Item to confirm' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /^To confirm/ })).toHaveCount(0);
      await checkScreen(page, testInfo, seen, `missed-tab-${name.source.slice(1, 8).toLowerCase()}-${look}`, 'Missed days');
      await noViolations(page);
    }
    await tab(/^Cleared 5$/).focus();
    await page.keyboard.press('ArrowRight'); // round to the first
    await expect(tab(/^To do 3$/)).toBeFocused();
    await page.goto('/dev/you/missed-days?settled');
    await expect(page.getByText('Nothing to do. Every missed day is dealt with.')).toBeVisible();
    await checkScreen(page, testInfo, seen, `missed-tab-none-${look}`, 'Missed days');
    await noViolations(page);
    expect(seen.pageErrors).toEqual([]);
  });
}

// The Auditor's walk, 23 Dec: after Clear on a short phone the line that says what was cleared was below the screen, and
// at 200% text the due time left the words 119px.
for (const big of [false, true]) {
  test(`CLEAR-SOME: on a 360 by 640 phone${big ? ' at 200% text' : ''}, the words have room and the "Cleared" line is on the screen`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== '390', 'the same at every width: it sets its own size');
    await page.setViewportSize({ width: 360, height: 640 });
    let line = false;
    await page.route('**/rest/v1/rpc/clear_missed_items*', (r) => !line ? r.abort('connectionreset') : r.fulfill({ json: null, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } }));
    await page.goto('/dev/you/missed-days?three');
    if (big) await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    await page.getByRole('button', { name: /^All / }).click();
    await page.getByRole('button', { name: /^Clear \w{3} \d+ \w{3} for Halimah/ }).click();
    const row = page.getByRole('dialog').getByRole('listitem').first();
    const [words, due] = await row.locator('label span:not(:has(span))').evaluateAll((l) => l.map((e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, bottom: r.bottom }; }));
    if (big) {
      expect(due!.y, 'the due time is under the words').toBeGreaterThanOrEqual(words!.bottom - 1);
      expect(Math.abs(due!.x - words!.x), 'and starts where they start').toBeLessThan(2);
    }
    expect(words!.width, 'the words are never squeezed').toBeGreaterThan(big ? 230 : 127);
    const clear = page.getByRole('dialog').getByRole('button', { name: /^Clear / });
    // What it clears is seen first: the foot held the sentence and "Not now" too, and at large text it hid every tick.
    await expect(clear).toBeInViewport({ ratio: 1 });
    const seen = await page.getByRole('dialog').getByRole('checkbox').evaluateAll((l) => l.filter((e) => {
      const r = e.getBoundingClientRect(); const at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return at === e || !!at?.contains(e);
    }).length);
    expect(seen, 'ticks in view when the sheet opens').toBeGreaterThanOrEqual(big ? 1 : 3);
    const no = page.getByRole('dialog').getByRole('button', { name: 'Not now' });
    await no.scrollIntoViewIfNeeded();
    await expect(no).toBeInViewport({ ratio: 1 });
    await expect(clear).toBeInViewport({ ratio: 1 });
    await clear.click();
    await expect(page.getByRole('alert')).toBeVisible();
    // The button goes off while it sends, and the browser then drops the keyboard to the top of the page.
    await expect(clear, 'after a failed Clear the keyboard is back on the button').toBeFocused();
    line = true;
    await clear.click();
    await expect(page.getByRole('dialog')).toBeHidden();
    const said = page.getByText(/^Cleared( for .+:|\. Nothing)/);
    await expect(said).toBeFocused();
    await expect(said).toBeInViewport({ ratio: 0.9 });
  });
}
