import { expect, test } from '@playwright/test';
import { hasMember, signIn } from './support';

// D-14 Done when (Dec-36), on real Today for the staging test member: the five prayers are there without
// the member setting anything up, and ticking Asr moves the ring and fills Asr's dot on the arc.
// Once, at 390, like the D-02 tick test (the widths share one member). Puts Asr back afterwards.
test.describe('Today: built-in salah', () => {
  test.skip(!hasMember(), 'No staging test member (e2e/setup-member.mjs has not run)');

  test('the five prayers are on Today, and ticking Asr moves the ring and the arc', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== '390', 'runs once');
    await signIn(page);
    await page.goto('/today');
    const asr = page.getByRole('checkbox', { name: /^Asr\b/ });
    const failed = page.getByText("We couldn't load your day");
    await expect(asr.or(failed)).toBeVisible();
    expect(await failed.isVisible(), 'Today loads').toBe(false);

    // The member set none of these up: they're built in (Dec-36). Friday's Dhuhr reads "Jumu'ah or Dhuhr" (Dec-43).
    for (const prayer of [/^Fajr\b/, /^(Jumu'ah or )?Dhuhr\b/, /^Asr\b/, /^Maghrib\b/, /^Isha\b/]) {
      await expect(page.getByRole('checkbox', { name: prayer })).toHaveCount(1);
    }
    await expect(page.getByText('Fajr, Dhuhr, Asr, Maghrib and Isha are built in.')).toBeVisible();
    test.skip(await asr.getAttribute('aria-disabled') === 'true', 'the day has locked (after 11pm Lagos time)');

    const hero = page.getByLabel(/Your day from 5am/);
    // The ring's number only. Its element also holds the arc's labels and the line under the number, so
    // take the first "N%" in it (the labels and times have no %; the number comes before the line under it).
    const ring = hero.locator('div', { hasText: '%' }).first();
    const pct = async () => ((await ring.innerText()).match(/\d+\s*%/)?.[0] ?? '').replace(/\s+/g, '');
    // A done action's dot on the arc is filled with the ink colour (DayArc); the sun is the accent.
    const doneDots = hero.locator('svg circle[fill="var(--ink)"]');
    const before = await asr.getAttribute('aria-checked');
    const pctBefore = await pct();
    expect(pctBefore).toMatch(/^\d+%$/);
    const dotsBefore = await doneDots.count();

    await asr.click();
    await page.getByRole('dialog').getByRole('button', { name: before === 'true' ? 'Yes, uncheck it' : 'Yes, Alhamdulillah' }).click();
    const after = before === 'true' ? 'false' : 'true';
    await expect(asr).toHaveAttribute('aria-checked', after);
    await expect.poll(pct).not.toBe(pctBefore);
    // Asr's dot changes with it (Asr sits on its own on the arc, more than an hour from Dhuhr and Maghrib).
    await expect(doneDots).toHaveCount(after === 'true' ? dotsBefore + 1 : dotsBefore - 1);

    // Back as it was, and sent before the page closes, so the next run starts the same.
    await asr.click();
    await page.getByRole('dialog').getByRole('button', { name: after === 'true' ? 'Yes, uncheck it' : 'Yes, Alhamdulillah' }).click();
    await expect(asr).toHaveAttribute('aria-checked', before ?? 'false');
    await expect.poll(pct).toBe(pctBefore);
    await expect.poll(() => page.evaluate(() => window.localStorage.getItem('wmt.pending-ticks.v1'))).toBeNull();
  });
});
