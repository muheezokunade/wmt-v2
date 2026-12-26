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

// CHANGE-REQUEST (#27, Reviewer 21 Dec): mid-month a member asks to change or delete an action, and admins decide in
// one Requests list. Sample data and no sign-in, in each look at 390, 820 and 1440; the one database call is answered
// here. The clock is 15 March, so the month-end window is closed.
for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`CHANGE-REQUEST: ask to change an action, and the admins' Requests in ${look}`, async ({ page }, testInfo) => {
    test.slow();
    const seen = watch(page);
    const sent: unknown[] = [];
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' };
    await page.route('**/rest/v1/rpc/request_action_change', async (route) => {
      if (route.request().method() === 'OPTIONS') { await route.fulfill({ status: 204, headers: cors }); return; }
      sent.push(route.request().postDataJSON());
      await route.fulfill({ status: 200, headers: cors, json: 'r-new' });
    });
    await page.route('**/rest/v1/rpc/my_action_requests', (route) => route.fulfill({ status: 200, headers: cors, json: [] }));
    await page.clock.install({ time: new Date('2027-03-15T10:00:00+01:00') });
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);

    // The goal page: each saved action offers "Request a change"; a waiting one says so.
    await page.goto('/dev/goals/g1/edit?requests');
    const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(showing).toBe(look);
    else test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');
    await expect(page.getByText('Change request: Waiting for an admin')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Request a change' }).first()).toHaveAttribute('href', /\/goals\/g1\/change\/a1\?month=/);

    // Asking: the edit, old and new side by side, the line, and the reason.
    await page.goto('/dev/goals/g1/change/a1');
    await page.getByLabel('Action', { exact: true }).fill('Pray Fajr in the masjid');
    await page.getByRole('switch', { name: 'This is a MUST' }).click();
    const table = page.getByRole('table', { name: 'What changes' });
    await expect(table.getByRole('row', { name: /^Action/ })).toContainText('Pray Fajr in the masjid');
    await expect(table.getByRole('row', { name: /^MUST/ })).toContainText('Yes');
    await expect(page.getByText('Until an admin approves, your action counts as it is now.')).toBeVisible();
    const send = page.getByRole('button', { name: 'Send request' });
    await expect(send).toBeDisabled();
    await page.getByLabel('Why?').fill('The masjid near my new flat has Fajr at a fixed time.');
    await expect(send).toBeEnabled();
    await checkScreen(page, testInfo, seen, `change-request-${look}`, 'Request a change');
    await noAxeFailures(page, 'request a change');
    await send.click();
    await expect(page.getByText(/Sent\. An admin will look at it/)).toBeVisible();
    expect(sent).toEqual([expect.objectContaining({ p_task: 'a1', p_kind: 'edit', p_after: expect.objectContaining({ title: 'Pray Fajr in the masjid', must: false }) })]);

    // A waiting request: no new one, and Cancel.
    await page.goto('/dev/goals/g1/change/a2?requests');
    await expect(page.getByText('WAITING FOR AN ADMIN', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Cancel the request' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Send request' })).toHaveCount(0);
    await noAxeFailures(page, 'a waiting request');

    // Admins: pauses and changes in one list.
    await page.goto('/dev/you/requests');
    await expect(page.getByRole('heading', { name: 'Waiting for an answer (4)' })).toBeVisible();
    const maryam = page.getByRole('region', { name: 'Maryam: change request' });
    await expect(maryam.getByRole('table', { name: 'Before and after' })).toContainText('Mon, Wed, Fri');
    await expect(maryam.getByText(/Last 90 days: 0 other change requests · 1 pause request/)).toBeVisible();
    await expect(page.getByRole('region', { name: 'Tunde: delete request' })).toContainText('His past days stay.');
    await expect(page.getByRole('region', { name: 'Halimah: pause request' })).toBeVisible();
    await expect(maryam.getByRole('button', { name: "Don't approve" })).toBeDisabled();
    await checkScreen(page, testInfo, seen, `requests-admin-${look}`, 'Requests');
    await noAxeFailures(page, 'requests for admins');
    expect(seen.pageErrors).toEqual([]);
  });
}

// BIG-TEXT (Reviewer, #830, 24 Dec): at 200% text on a phone, no word or number on "Request a change" is split across lines,
// and every pillar name on New goal shows whole. At 100% the table stays a table.
test.describe('BIG-TEXT at 390', () => {
  /** How many lines each piece of text takes: one word or number must never take two. */
  const lines = (page: Page, selector: string) => page.locator(selector).evaluateAll((all) => all.map((el) => {
    const words = (el.textContent ?? '').trim().split(/\s+/);
    const range = document.createRange();
    const text = [...el.childNodes].find((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim());
    if (!text) return { text: el.textContent, split: false };
    range.selectNodeContents(text);
    const tops = new Set([...range.getClientRects()].map((r) => Math.round(r.top)));
    return { text: el.textContent, split: words.length === 1 && tops.size > 1 };
  }));

  for (const size of [200, 100]) {
    test(`at ${size}% text`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.addInitScript((s) => document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = `${s}%`; }), size);
      await page.goto('/dev/goals/g1/change/a2?requests');
      await expect(page.getByRole('table', { name: 'Your change' })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
      expect((await lines(page, 'td, tbody th, dd')).filter((l) => l.split)).toEqual([]);
      // Side by side while it fits; under one another with large text.
      const [now, after] = [page.getByRole('cell', { name: 'Every day' }), page.getByRole('cell', { name: 'Mon, Wed, Fri' })];
      const [a, b] = [(await now.boundingBox())!, (await after.boundingBox())!];
      expect(size === 200 ? b.y > a.y : Math.abs(b.y - a.y) < 2).toBe(true);
    });
  }
});

// BIG-TEXT (Reviewer, c338): the pillars are four in a row or two rows of two, never three and one, and no name is cut; at 100%
// always four. The summary, once stacked, has more room between pairs than inside one.
for (const width of [320, 360, 390, 412]) {
  for (const size of [100, 130, 200]) {
    test(`BIG-TEXT: pillars and summary at ${width} wide, ${size}% text`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.addInitScript((s) => document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = `${s}%`; }), size);
      await page.goto('/dev/goals/new');
      const pillars = page.getByRole('radiogroup', { name: 'Pillar' }).getByRole('radio');
      await expect(pillars).toHaveCount(4);
      const shape = await pillars.evaluateAll((all) => {
        const tops = all.map((p) => Math.round(p.getBoundingClientRect().top));
        const cut = all.filter((p) => { const b = p.getBoundingClientRect(); const q = p.querySelector('span')!.getBoundingClientRect(); return q.left < b.left - 0.5 || q.right > b.right + 0.5; });
        return { rows: new Set(tops).size, first: tops.filter((t) => t === tops[0]).length, cut: cut.map((p) => p.textContent) };
      });
      expect(shape.cut).toEqual([]);
      expect([[1, 4], [2, 2]]).toContainEqual([shape.rows, shape.first]);
      if (size === 100) expect([shape.rows, shape.first]).toEqual([1, 4]);
      await page.goto('/dev/goals/g1/change/a1');
      const pairs = await page.locator('dl').first().evaluate((dl) => {
        const rows = [...dl.children].map((d) => [d.querySelector('dt')!.getBoundingClientRect(), d.querySelector('dd')!.getBoundingClientRect()]);
        const stacked = rows[0]![1].top > rows[0]![0].top + 2;
        return { stacked, inside: Math.round(rows[0]![1].top - rows[0]![0].bottom), between: Math.round(rows[1]![0].top - rows[0]![1].bottom) };
      });
      if (pairs.stacked) expect(pairs.between).toBeGreaterThan(pairs.inside + 4);
      if (size === 100) expect(pairs.stacked).toBe(false);
    });
  }
}
