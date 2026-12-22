import { expect, test } from '@playwright/test';
import { canTick, hasMember, showDone, signIn } from './support';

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
    const doneLine = page.getByRole('button', { name: /^\d+ done\b/ });
    // The ring, from its own line ("2 of 8 done"), agrees with how many the done line holds. Not a figure kept from
    // before the tick: the other specs tick for the same member at the same time.
    const ringAgrees = async () => {
      const text = await hero.innerText();
      const [, done, total] = (text.match(/(\d+) of (\d+) done/) ?? []).map(Number);
      const held = (await doneLine.count()) ? parseInt(await doneLine.innerText(), 10) : 0;
      return done === held && Number(text.match(/(\d+)\s*%/)?.[1]) === Math.floor((100 * done) / total);
    };
    // Still to do: a ticked prayer leaves this list for the done line.
    const open = page.getByRole('region', { name: /^(Today's actions|Next)$/ }).getByRole('checkbox', { name: /^Asr\b/ });
    const isTicked = async (on: boolean) => {
      if (on) await showDone(page);
      await expect(asr).toHaveAttribute('aria-checked', String(on));
      await expect(open).toHaveCount(on ? 0 : 1);
      await expect.poll(ringAgrees).toBe(true);
    };
    const before = (await asr.getAttribute('aria-checked')) === 'true';
    await isTicked(before);

    await asr.click();
    await page.getByRole('dialog').getByRole('button', { name: before ? 'Yes, uncheck it' : 'Yes, Alhamdulillah' }).click();
    await isTicked(!before);

    // Back as it was, and sent before the page closes, so the next run starts the same.
    await asr.click();
    await page.getByRole('dialog').getByRole('button', { name: before ? 'Yes, Alhamdulillah' : 'Yes, uncheck it' }).click();
    await isTicked(before);
    await expect.poll(() => page.evaluate(() => window.localStorage.getItem('wmt.pending-ticks.v1'))).toBeNull();
  });
});
