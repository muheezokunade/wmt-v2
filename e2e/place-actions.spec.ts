import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type Page } from '@playwright/test';
import { checkScreen, watch } from './support';

// PLACE-ACTIONS (Reviewer, 19 Dec): a member moved from the old app has eight "Any time" actions, which Today showed
// in one "DURING THE DAY" block. The one-time "Set times" row and "When do you usually do this?" (···), at
// 390 px in Plain, Dawn and Dusk. Sample data (/dev/today?moved), no sign-in; the two database calls are answered here.
const axeSource = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const LOOKS = ['plain', 'dawn', 'dusk'] as const;
const MOVED = ['Do Istighfar', 'Do Skincare', 'Follow my Diet', 'Gym workout', 'Read 10 pages', 'Drink 2 litres of water', 'Journal', 'Call my parents'];

async function noContrastFailures(page: Page) {
  await page.evaluate(axeSource);
  const violations = await page.evaluate(async () =>
    (await (window as unknown as { axe: { run: (o: object) => Promise<{ violations: Array<{ id: string }> }> } }).axe.run({ runOnly: ['color-contrast'] })).violations.map((v) => v.id));
  expect(violations).toEqual([]);
}

/** The same day as the preview's ?moved, with whatever times have been saved (what my_day would return). */
function movedDay(anchors: Record<string, { anchor: string; at_time: string | null }>) {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(new Date());
  const keys = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
  return {
    day, now: new Date().toISOString(), lock_at: `${day}T22:00:00.000Z`, time_zone: 'Africa/Lagos', standard_pct: 80,
    tasks: [
      ...keys.map((k, i) => ({ id: `salah-${k}`, title: ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'][i], anchor: ['after_fajr', 'after_zuhr', 'after_asr', 'after_maghrib', 'after_isha'][i],
        at_time: null, must: false, goal_id: null, pillar: 'faith', done: i < 2, builtin: k })),
      ...MOVED.map((title, i) => ({ id: `m${i + 1}`, title, anchor: anchors[`m${i + 1}`]?.anchor ?? 'any_time', at_time: anchors[`m${i + 1}`]?.at_time ?? null,
        must: false, goal_id: 'g1', pillar: 'faith', done: false })),
    ],
    result: null, yesterday: null, stats: { coins: 46, xp: 2860, streak: 12, best_streak: 20 }, week: { on_track: 3, closed: 3 },
    family: null, has_goals: true, plan_month: null,
  };
}

for (const look of LOOKS) {
  test(`PLACE-ACTIONS: place your actions, then ··· for one, in ${look}`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== '390', 'the brief asks for 390');
    const seen = watch(page);
    const saved: Record<string, { anchor: string; at_time: string | null }> = {};
    const calls: unknown[] = [];
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
    await page.route('**/rest/v1/rpc/set_action_time', async (route) => {
      if (route.request().method() === 'OPTIONS') { await route.fulfill({ status: 204, headers: cors }); return; }
      const body = route.request().postDataJSON() as { p_task: string; p_anchor: string; p_at_time: string | null };
      calls.push(body);
      saved[body.p_task] = { anchor: body.p_anchor, at_time: body.p_at_time };
      await route.fulfill({ status: 200, headers: cors, json: body.p_anchor });
    });
    await page.route('**/rest/v1/rpc/my_day', async (route) => {
      if (route.request().method() === 'OPTIONS') { await route.fulfill({ status: 204, headers: cors }); return; }
      await route.fulfill({ status: 200, headers: cors, json: movedDay(saved) });
    });
    await page.addInitScript((choice) => window.localStorage.setItem('wmt.look', choice), look);

    await page.goto('/dev/today?moved');
    const shown = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    if (process.env.LOOKS_ON === '1') expect(shown).toBe(look);
    else test.skip(look !== 'plain' && shown !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');

    // The card: every moved action, each starting on "Any time"; the built-in prayers aren't in it.
    // M-30: Today has one row for them; the choices are in its sheet.
    const row = page.getByRole('region', { name: 'Actions with no time yet' });
    await expect(row).toContainText('8 actions have no time yet.');
    await checkScreen(page, testInfo, seen, `place-actions-row-${look}`, 'Today');
    await row.getByRole('button', { name: 'Set times' }).click();
    const card = page.getByRole('dialog', { name: 'When do you do these?' });
    for (const title of MOVED) {
      await expect(card.getByRole('radiogroup', { name: title }).getByRole('radio', { name: 'Any time' })).toHaveAttribute('aria-checked', 'true');
    }
    await expect(card.getByRole('radiogroup', { name: 'Fajr' })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await checkScreen(page, testInfo, seen, `place-actions-card-${look}`, 'Today');
    await noContrastFailures(page);

    // She places three; the other five stay "Any time" (a real choice), and only the three are sent.
    await card.getByRole('radiogroup', { name: 'Do Istighfar' }).getByRole('radio', { name: 'After Fajr' }).click();
    await card.getByRole('radiogroup', { name: 'Gym workout' }).getByRole('radio', { name: 'After Asr' }).click();
    await card.getByRole('radiogroup', { name: 'Journal' }).getByRole('radio', { name: 'Evening' }).click();
    await card.getByRole('button', { name: 'Save' }).click();
    await expect(card).toHaveCount(0);
    await expect(row).toHaveCount(0);
    expect(calls).toEqual([
      { p_task: 'm1', p_anchor: 'after_fajr', p_at_time: null },
      { p_task: 'm4', p_anchor: 'after_asr', p_at_time: null },
      { p_task: 'm7', p_anchor: 'evening', p_at_time: null },
    ]);
    // Today sorts them by her day: Istighfar at Fajr, the gym after Asr, the journal in the evening.
    const list = page.locator('[class*="_list_"]'); // TODAY-BACK: the old list, under its heading
    const order = () => page.getByRole('checkbox').evaluateAll((rows) => rows.map((r) => r.getAttribute('aria-label') ?? ''));
    const before = (names: string[], a: string, b: string) => names.findIndex((n) => n.startsWith(a)) < names.findIndex((n) => n.startsWith(b));
    const placed = await order();
    expect(before(placed, 'Asr', 'Gym workout'), placed.join(' | ')).toBe(true);
    expect(before(placed, 'Gym workout', 'Maghrib'), placed.join(' | ')).toBe(true);
    expect(before(placed, 'Gym workout', 'Journal'), placed.join(' | ')).toBe(true);
    await checkScreen(page, testInfo, seen, `place-actions-placed-${look}`, 'Today');

    // The time on one more: "When do you usually do this?", from today.
    await page.getByRole('button', { name: /^When do you usually do Do Skincare\?/ }).click();
    const sheet = page.getByRole('dialog', { name: 'When do you usually do this?' });
    await expect(sheet).toContainText("what counts doesn't change");
    await sheet.getByRole('radio', { name: 'After Isha' }).click();
    await checkScreen(page, testInfo, seen, `place-actions-sheet-${look}`, 'Today');
    await noContrastFailures(page);
    await sheet.getByRole('button', { name: 'Save' }).click();
    await expect(sheet).toHaveCount(0);
    expect(calls.at(-1)).toEqual({ p_task: 'm2', p_anchor: 'after_isha', p_at_time: null });
    await expect(list.getByRole('checkbox', { name: 'Do Skincare, After Isha' })).toBeVisible();
    expect(before(await order(), 'Isha', 'Do Skincare')).toBe(true);
    // Reload: saved means it doesn't come back.
    await page.reload();
    await expect(page.getByRole('checkbox', { name: /^Gym workout/ })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Actions with no time yet' })).toHaveCount(0);
    expect(seen.pageErrors).toEqual([]);
  });
}
