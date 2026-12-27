import { expect, test } from '@playwright/test';
import { answerSheet, canTick, hasMember, showDone, signIn } from './support';

// D-14 Done when (Dec-36), on real Today for the staging test member: the five prayers are there without
// the member setting anything up, and ticking Asr moves the ring and folds Asr into the done line.
// Once, at 390, like the D-02 tick test (the widths share one member). Puts Asr back afterwards.
test.describe('Today: built-in salah', () => {
  test.skip(!hasMember(), 'No staging test member (e2e/setup-member.mjs has not run)');

  test('the five prayers are on Today, and ticking Asr moves the ring and the list', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== '390', 'runs once');
    await signIn(page);
    await page.goto('/today');
    const asr = page.getByRole('checkbox', { name: /^Asr\b/ });
    test.skip(!(await canTick(page, asr)), 'the day has locked (after 11pm Lagos time)');

    // The member set none of these up: they're built in (Dec-36). Friday's Dhuhr reads "Jumu'ah or Dhuhr" (Dec-43).
    for (const prayer of [/^Fajr\b/, /^(Jumu'ah or )?Dhuhr\b/, /^Asr\b/, /^Maghrib\b/, /^Isha\b/]) {
      await expect(page.getByRole('checkbox', { name: prayer })).toHaveCount(1);
    }

    const hero = page.getByLabel(/^Your day\b/);
    // TODAY-BACK: the list's heading ("2 of 8 done · locks 11:00pm") agrees with the ring and with the ticked rows. Not a
    // figure kept from before the tick: the other specs tick for the same member at the same time.
    const heading = page.getByText(/^\d+ of \d+ done · /);
    const ringAgrees = async () => {
      // TODAY-DONE: the ticked rows are in the done row, which is there only when something is done.
      if (await page.getByRole('button', { name: /^\d+ done\b/ }).isVisible()) await showDone(page);
      const [, done, total] = ((await heading.innerText()).match(/^(\d+) of (\d+) done/) ?? []).map(Number);
      const ticked = await page.getByRole('checkbox', { checked: true }).evaluateAll((rows) => rows.filter((r) => !/Taraweeh/.test(r.getAttribute('aria-label') ?? '')).length);
      return done === ticked && Number((await hero.innerText()).match(/(\d+)\s*%/)?.[1]) === Math.floor((100 * done) / total!);
    };
    const isTicked = async (on: boolean) => {
      if (on) await showDone(page);
      await expect(asr).toHaveAttribute('aria-checked', String(on));
      await expect.poll(ringAgrees).toBe(true);
    };
    const before = (await asr.getAttribute('aria-checked')) === 'true';
    await isTicked(before);

    await asr.click();
    await answerSheet(page, before ? 'Yes, uncheck it' : 'Yes, Alhamdulillah');
    await isTicked(!before);

    // Back as it was, and sent before the page closes, so the next run starts the same.
    // UNTICK: a tap on the row just ticked waits 1.5 seconds (Today's UNTICK_PAUSE_MS).
    if (!before) await page.waitForTimeout(1600);
    await asr.click();
    await answerSheet(page, before ? 'Yes, Alhamdulillah' : 'Yes, uncheck it');
    await isTicked(before);
    await expect.poll(() => page.evaluate(() => window.localStorage.getItem('wmt.pending-ticks.v1'))).toBeNull();
  });
});
