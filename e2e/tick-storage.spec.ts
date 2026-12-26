import { expect, test } from '@playwright/test';
import { checkScreen, watch } from './support';

// TICK-STORAGE (second audit, High): the phone's storage is full. The tap used to vanish. Now it stays ticked with
// "Not saved · Retry" until the server has it. Sample data (/dev/today), no sign-in; the tick call is answered here.
/** OFFLINE-1: a build with VITE_OFFLINE on. Ticks are then in the phone's database, so that is full as well. */
const OFFLINE = process.env.OFFLINE_ON === '1';
for (const look of ['plain', 'dawn', 'dusk'] as const) {
  test(`TICK-STORAGE: a tap on a full phone says "Not saved", and Retry saves it, in ${look}`, async ({ page }, testInfo) => {
    const seen = watch(page);
    const sent: Array<{ p_mutation: string }> = [];
    let up = false;
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, OPTIONS' };
    await page.route('**/rest/v1/rpc/set_task_done', async (route) => {
      if (route.request().method() === 'OPTIONS') { await route.fulfill({ status: 204, headers: cors }); return; }
      sent.push(route.request().postDataJSON() as { p_mutation: string });
      if (up) await route.fulfill({ status: 200, headers: cors, json: { done: 1, total: 8, pct: 12 } });
      else await route.fulfill({ status: 503, headers: cors, json: { message: 'upstream unavailable' } });
    });
    await page.addInitScript(({ choice, offline }) => {
      window.localStorage.setItem('wmt.look', choice);
      const real = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key: string, value: string) {
        if (key === 'wmt.pending-ticks.v1' || key.startsWith('wmt.offline-item:')) throw new DOMException('full', 'QuotaExceededError');
        real.call(this, key, value);
      };
      if (!offline) return;
      for (const write of ['put', 'add'] as const) IDBObjectStore.prototype[write] = () => { throw new DOMException('full', 'QuotaExceededError'); };
      // The store sends only for whoever is signed in, and the sample member (/dev/today) isn't.
      window.localStorage.setItem('wmt-auth', JSON.stringify({ access_token: 'sample', refresh_token: 'sample', token_type: 'bearer', expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: 'me' } }));
    }, { choice: look, offline: OFFLINE });
    await page.goto('/dev/today?at=12:00');
    const showing = (await page.locator('html').getAttribute('data-look')) ?? 'plain';
    test.skip(look !== 'plain' && showing !== look, 'this build has Looks off (VITE_LOOKS), so only Plain shows');

    const action = page.getByRole('checkbox', { name: /Walk 6,000 steps/ });
    await action.click();
    await page.getByRole('dialog').getByRole('button', { name: 'Yes, Alhamdulillah' }).click();
    await expect(action).toHaveAttribute('aria-checked', 'true');
    const retry = page.getByRole('button', { name: 'Retry saving Walk 6,000 steps' });
    await expect(retry).toBeVisible();
    await expect(page.getByText('Not saved', { exact: true })).toHaveCount(1);
    await expect.poll(() => sent.length).toBeGreaterThan(0); // it was sent straight away
    await checkScreen(page, testInfo, seen, `tick-not-saved-${look}`, 'Today');

    up = true;
    await retry.click();
    await expect(retry).toHaveCount(0);
    // TODAY-DONE: saved now, it folds into the done row.
    await page.getByRole('button', { name: /^\d+ done/ }).click();
    await expect(action).toHaveAttribute('aria-checked', 'true');
    expect(new Set(sent.map((s) => s.p_mutation)).size, 'every try is the same tick').toBe(1);
    expect(seen.pageErrors).toEqual([]);
  });
}
