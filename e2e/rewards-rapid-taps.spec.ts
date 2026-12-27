import { expect, test, type Page } from '@playwright/test';
import { answerSheet, canTick, hasMember, showDone, signIn } from './support';

// G-03 strict standard (#27, 12 Dec): "rapid tapping in the app (20 ticks/unticks in 2 s) holding the daily
// cap with no award twice", and "a member with real activity rebuilt from the ledgers". On real Today,
// signed in as the staging test member (who has real history: closed and missed days, the missed-day
// fixture). After 20 taps as fast as the confirm sheet allows:
//   - XP and coins stored in member_stats equal their append-only ledgers, in every Space of the member;
//   - an even number of taps leaves both balances where they started (nothing awarded twice);
//   - no ledger key appears twice.
// Read with the member's own session (RLS lets members read their own ledgers). Once, at 390, on an
// action no other spec ticks: quran-reader-member.spec.ts reads for 25 s while this runs, and waits for "Read 2 pages of
// Qur'an" to be ticked, so this one used to untick it under its feet. Leaves the action as it found it.
type Row = Record<string, number | string>;

async function api(page: Page, headers: Record<string, string>, origin: string, path: string): Promise<Row[]> {
  const res = await page.request.get(`${origin}/rest/v1/${path}`, { headers });
  expect(res.ok(), `GET ${path.split('?')[0]}: HTTP ${res.status()}`).toBe(true);
  return (await res.json()) as Row[];
}

async function balances(page: Page, headers: Record<string, string>, origin: string) {
  const [stats, xp, coins] = await Promise.all([
    api(page, headers, origin, 'member_stats?select=space_id,xp,coins'),
    api(page, headers, origin, 'xp_ledger?select=space_id,amount,key'),
    api(page, headers, origin, 'coin_ledger?select=space_id,amount,key'),
  ]);
  const sum = (rows: Row[], space: string) => rows.filter((r) => r.space_id === space).reduce((n, r) => n + Number(r.amount), 0);
  const twice = (rows: Row[]) => {
    const seen = new Set<string>();
    return rows.filter((r) => { const k = `${r.space_id}|${r.key}`; if (seen.has(k)) return true; seen.add(k); return false; }).length;
  };
  return {
    perSpace: stats.map((s) => ({
      space: String(s.space_id), xp: Number(s.xp), coins: Number(s.coins),
      ledgerXp: sum(xp, String(s.space_id)), ledgerCoins: sum(coins, String(s.space_id)),
    })),
    keysTwice: twice(xp) + twice(coins),
  };
}

test.describe('Rewards under rapid tapping', () => {
  test.skip(!hasMember(), 'No staging test member (e2e/setup-member.mjs has not run)');

  // A-01 / F-18 (#27, 15 Dec): at 390 this test times out waiting for the confirm sheet, also on a
  // quiet staging, and the trace can't be read from the PR. On a failure, print what the page shows
  // (its accessibility tree: which sheet is open, whether the action is paused) into the job log.
  const calls: string[] = [];
  test.beforeEach(({ page }) => {
    calls.length = 0;
    page.on('response', (r) => {
      const path = new URL(r.url()).pathname;
      if (/\/rest\/v1\/rpc\//.test(path)) calls.push(`${new Date().toISOString().slice(11, 23)} ${r.status()} ${path.split('/rpc/')[1]}`);
    });
  });
  test.afterEach(async ({ page }, testInfo) => {
    if (testInfo.status === testInfo.expectedStatus) return;
    console.log(`[rapid-taps] last calls:\n${calls.slice(-40).join('\n')}`);
    const dialogs = await page.getByRole('dialog').evaluateAll((els) => els.map((e) => e.getAttribute('aria-labelledby')));
    const action = page.getByRole('checkbox', { name: /Pray Fajr on time/ });
    const state = (await action.count())
      ? { checked: await action.getAttribute('aria-checked'), disabled: await action.getAttribute('aria-disabled') }
      : null;
    console.log(`[rapid-taps] url=${page.url()} dialogs=${JSON.stringify(dialogs)} action=${JSON.stringify(state)}`);
    console.log(`[rapid-taps] page:\n${await page.locator('body').ariaSnapshot().catch((e) => String(e))}`);
  });

  test('20 quick ticks and unticks: balances rebuild from the ledgers, nothing is awarded twice', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== '390', 'runs once');
    await signIn(page);
    // The app's own Supabase request gives the address, its public key and the member's token.
    const first = page.waitForRequest((r) => r.url().includes('/rest/v1/') && Boolean(r.headers().authorization));
    await page.goto('/today');
    const req = await first;
    const origin = new URL(req.url()).origin;
    const headers = { apikey: req.headers().apikey ?? '', authorization: req.headers().authorization ?? '' };

    const action = page.getByRole('checkbox', { name: /Pray Fajr on time/ });
    test.skip(!(await canTick(page, action)), 'the day has locked or ticking is paused');

    const before = await balances(page, headers, origin);
    for (const s of before.perSpace) {
      expect.soft(s.xp, `XP in ${s.space} equals its ledger before tapping`).toBe(s.ledgerXp);
      expect.soft(s.coins, `coins in ${s.space} equal their ledger before tapping`).toBe(s.ledgerCoins);
    }
    const start = await action.getAttribute('aria-checked');

    const started = Date.now();
    for (let i = 0; i < 20; i += 1) {
      const on = (await action.getAttribute('aria-checked')) === 'true';
      // TODAY-BACK: the row can sit just where the sheet's button was, and a quicker second tap there is ignored (lib/secondTap.ts).
      // UNTICK: and a tap on the row just ticked waits 1.5 seconds (Today's UNTICK_PAUSE_MS).
      if (i > 0) await page.waitForTimeout(on ? 1600 : 450);
      await action.click();
      await answerSheet(page, on ? 'Yes, uncheck it' : 'Yes, Alhamdulillah');
      if (!on) await showDone(page);
      await expect(action).toHaveAttribute('aria-checked', on ? 'false' : 'true');
    }
    const ms = Date.now() - started;
    testInfo.annotations.push({ type: 'taps', description: `20 ticks and unticks in ${ms} ms (each through the confirm sheet)` });
    await expect(action).toHaveAttribute('aria-checked', start ?? 'false');
    await expect.poll(() => page.evaluate(() => window.localStorage.getItem('wmt.pending-ticks.v1')), { timeout: 15_000 }).toBeNull();

    // The server settles every tick before the balances are read again.
    await expect.poll(async () => JSON.stringify((await balances(page, headers, origin)).perSpace), { timeout: 15_000 })
      .toBe(JSON.stringify(before.perSpace));
    const after = await balances(page, headers, origin);
    for (const s of after.perSpace) {
      expect(s.xp, `XP in ${s.space} equals its ledger`).toBe(s.ledgerXp);
      expect(s.coins, `coins in ${s.space} equal their ledger`).toBe(s.ledgerCoins);
    }
    expect(after.keysTwice, 'ledger keys used twice').toBe(0);
  });
});
