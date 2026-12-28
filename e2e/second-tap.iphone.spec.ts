import { expect, test, type Locator, type Page } from './helpers/test';
import { answerPrayerTimes } from './prayerTimes';

/**
 * lib/secondTap.ts covers the whole app, so the Reviewer (#830, 24 Dec) asked for the iPhone's own engine: a double tap does
 * one thing, and no honest tap is lost, however fast. Real taps on the screen, sample data only.
 */
const PERSON = 450; // someone very quick, tapping the same spot on purpose

const middle = async (on: Locator) => {
  const box = (await on.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};
const tap = async (page: Page, on: Locator) => {
  await on.scrollIntoViewIfNeeded();
  // Where it comes to rest: a card can still be moving down for the one just ticked above it.
  let at = await middle(on);
  for (let before = { x: -1, y: -1 }; before.x !== at.x || before.y !== at.y;) {
    before = at;
    await page.waitForTimeout(60);
    at = await middle(on);
  }
  await page.touchscreen.tap(at.x, at.y);
  return at;
};

test.skip(({ hasTouch }) => !hasTouch, 'taps on the screen: the laptop width has none');

// The app's service worker would fetch the prayer times itself, past the test's answer (page.route doesn't see its
// requests): WebKit showed the real times now and then. These tests answer them, so it's kept out.
test.use({ serviceWorkers: 'block' });


test('a double tap on "Use 100 coins instead" only asks', async ({ page }) => {
  await page.goto('/dev/looks/missed/note?coins');
  const ask = page.getByRole('button', { name: 'Use 100 coins instead' });
  const spend = page.getByRole('dialog').getByRole('button', { name: 'Use 100 coins' });
  await ask.click();
  const at = await middle(spend);
  await page.keyboard.press('Escape');
  await expect(spend).toHaveCount(0);
  // Its own button exactly where the sheet's comes up.
  await ask.evaluate((button, top) => {
    document.body.style.paddingBottom = '100vh';
    const box = button.getBoundingClientRect();
    window.scrollBy({ top: box.y + box.height / 2 - top, behavior: 'instant' });
  }, at.y);
  await page.waitForTimeout(700);
  await page.touchscreen.tap(at.x, at.y);
  await expect(spend).toBeVisible();
  await page.touchscreen.tap(at.x, at.y);
  await page.waitForTimeout(400);
  await expect(page.getByRole('dialog', { name: 'Use 100 coins instead?' })).toBeVisible();
  await expect(spend).toBeEnabled();
});

test('sheets open and close, again and again, without losing a tap', async ({ page }) => {
  await page.goto('/dev/looks/missed/note?coins');
  for (let i = 0; i < 4; i += 1) {
    await tap(page, page.getByRole('button', { name: 'Use 100 coins instead' }));
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.waitForTimeout(PERSON);
    await tap(page, page.getByRole('button', { name: 'Keep my coins' }));
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.waitForTimeout(PERSON);
  }
});

// PRAYER-STILL (Reviewer, #830 27 Dec): Today's tests answer the prayer times themselves, at once and after 2.5 seconds, so no run
// depends on an outside service or on when its answer lands. What's ticked is compared by each action's id (data-task): an
// action's name gains its time when the times arrive ("Fajr" becomes "Fajr, 5:41am").
const PRAYER_TIMES = [0, 2500] as const;
const when = (late: number) => (late ? 'prayer times after 2.5 s' : 'prayer times at once');

for (const late of PRAYER_TIMES) test(`thirteen actions ticked one after another, fast: every tap counts (${when(late)})`, async ({ page }) => {
  await answerPrayerTimes(page, late);
  await page.goto('/dev/today?moved&at=12:00'); // a fixed time, so the day isn't closed when the run is late at night
  const undone = page.getByRole('checkbox', { checked: false });
  const done = page.getByRole('checkbox', { checked: true });
  await page.getByRole('button', { name: /^\d+ done/ }).click(); // TODAY-DONE: done actions are in the done row
  await expect(done).toHaveCount(2);
  for (let i = 0; i < 2; i += 1) {
    // TODAY-TEN (M-13): scrolled into view, the done row lands where "N done" or "Yes, uncheck it" was just tapped (2px away).
    await page.waitForTimeout(PERSON);
    await done.first().click();
    await page.waitForTimeout(PERSON); // TODAY-BACK: a row can sit just where the sheet's button comes up (lib/secondTap.ts)
    await page.getByRole('button', { name: 'Yes, uncheck it' }).click();
    await expect(undone).toHaveCount(12 + i);
  }
  await expect(undone).toHaveCount(13);
  await page.waitForTimeout(PERSON);
  // More than two taps a second. The whole row can be tapped, and some rows sit just where "Yes" was.
  for (let i = 0; i < 13; i += 1) {
    await tap(page, undone.first());
    const yes = page.getByRole('button', { name: 'Yes, Alhamdulillah' });
    await expect(yes, `the sheet for action ${i + 1}`).toBeVisible();
    await page.waitForTimeout(PERSON - 130); // the tap itself takes the rest
    await tap(page, yes);
    await expect(yes, `the answer for action ${i + 1}`).toHaveCount(0);
    await page.waitForTimeout(PERSON - 130);
  }
  await expect(page.getByText(/^13 of 13 done/)).toBeVisible();
});

test('the voice recorder: Record, then Stop on the same spot', async ({ page }) => {
  // No microphone here: silence from the page's own audio.
  await page.addInitScript(() => {
    const quiet = async () => {
      const audio = new AudioContext();
      const out = audio.createMediaStreamDestination();
      audio.createOscillator().connect(out);
      return out.stream;
    };
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: quiet } });
  });
  await page.goto('/dev/looks/missed/note?nowhatsapp'); // NOTES-ON-WHATSAPP: where the recorder still shows
  await tap(page, page.getByRole('button', { name: 'Start recording' }));
  const stop = page.getByRole('button', { name: 'Stop recording' });
  await expect(stop).toBeVisible();
  await page.waitForTimeout(PERSON);
  await tap(page, stop);
  await expect(stop).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Play your note' })).toBeVisible();
});

test("the Qur'an's pages turn as fast as anyone taps", async ({ page }) => {
  await page.goto('/dev/quran/read');
  const next = page.getByRole('button', { name: 'Next page' });
  await expect(page.getByText('Page 604 of 604')).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined)); // the Arabic letters make the page taller, and the button moves down
  for (const now of [1, 2, 3]) {
    await tap(page, next);
    await expect(page.getByText(`Page ${now} of 604`)).toBeVisible();
  }
});

test('typing the sign-in code', async ({ page }) => {
  await page.addInitScript(() => {
    window.sessionStorage.setItem('wmt.signin.email', 'member@example.test');
    window.sessionStorage.setItem('wmt.signin.sent_at', String(Date.now()));
  });
  await page.goto('/signin/code');
  const field = page.getByLabel('8-digit code', { exact: true });
  await tap(page, field);
  await expect(field).toBeFocused();
  await tap(page, field); // again, to bring up Paste
  await expect(field).toBeFocused();
  await page.keyboard.type('1234567', { delay: 20 });
  await expect(field).toHaveValue('1234567');
});

for (const late of PRAYER_TIMES) test(`a tick, then two more taps on the same spot: it stays ticked (${when(late)})`, async ({ page }) => {
  // UNTICK (#830, 26 Dec): with the done group open, the row just ticked can sit where "Yes, Alhamdulillah" was. A tap
  // there within 1.5 seconds doesn't open "Uncheck this task?", and if the sheet does open, its main button keeps the tick.
  // TICK-STILL (Reviewer, 27 Dec 13:26): the ticked action now stays with the done ones (it used to come back into the list
  // after five seconds), so it's looked for there, in the done group, with every other done action.
  await answerPrayerTimes(page, late);
  await page.goto('/dev/today?at=12:00');
  const doneLine = page.getByRole('button', { name: /^\d+ done/ });
  await doneLine.click();
  await expect(doneLine).toHaveAttribute('aria-expanded', 'true');   // open, so the next row doesn't slide down under the tap
  // A person's pause (Reviewer, #830 28 Dec 15:20). On the iPhone project's short screen (390 x 664) Playwright scrolls the
  // done line and then the first open tile to the middle before pressing, so both land on the same point about 120 ms apart:
  // the double-tap guard then rightly ignores the second as the same tap twice, and the tick never happens. A member has to
  // scroll between those two taps, so they never meet it; the guard stays as it is.
  await page.waitForTimeout(PERSON);
  const checkedIds = () => page.$$eval('[role=checkbox][aria-checked=true]', (els) => els.map((e) => e.getAttribute('data-task')!));
  const before = await checkedIds();
  const open = page.getByRole('checkbox', { checked: false }).first();
  const id = (await open.getAttribute('data-task'))!;
  const action = page.locator(`[data-task="${id}"]`);
  await tap(page, open);
  const at = await tap(page, page.getByRole('dialog').getByRole('button', { name: 'Yes, Alhamdulillah' }));
  await page.waitForTimeout(600);
  await page.touchscreen.tap(at.x, at.y);
  await page.waitForTimeout(600);
  await page.touchscreen.tap(at.x, at.y);
  await page.waitForTimeout(300);
  // Close any sheet those taps opened, without answering it.
  if (await page.getByRole('dialog').count()) await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // The done group, open: the action is ticked there, and no other action was unticked.
  if ((await doneLine.getAttribute('aria-expanded')) !== 'true') await doneLine.click();
  await expect(action).toHaveAttribute('aria-checked', 'true');
  const after = await checkedIds();
  for (const was of before) expect(after, `${was} is still ticked`).toContain(was);
  expect(after).toContain(id);
});

for (const late of PRAYER_TIMES) for (const extra of [0, 3] as const) {
  test(`quick taps down the list, done group open with ${7 + extra} done: a tap meant for the next task never unticks one already done (${when(late)})`, async ({ page }) => {
    // #830 (Reviewer, 27 Dec): a member had five ticks switched off within two minutes. With the done group open, the row
    // just ticked landed in the same spot, so the rhythm "tap the row, tap Yes" ticked, then unticked, actions. Now ticking
    // closes the group (DONE-CLOSES), the row waits 1.5 s, and the untick sheet leads with "Keep it checked".
    await answerPrayerTimes(page, late);
    await page.goto('/dev/today?at=12:00');
    const doneLine = page.getByRole('button', { name: /^\d+ done/ });
    await expect(doneLine).toBeVisible();
    for (let i = 0; i < extra; i += 1) {
      await page.locator('section [role=checkbox][aria-checked=false]').first().click();
      await page.getByRole('dialog').getByRole('button', { name: 'Yes, Alhamdulillah' }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
    await doneLine.click();
    await expect(doneLine).toHaveAttribute('aria-expanded', 'true');
    const checkedNow = () => page.$$eval('[role=checkbox][aria-checked=true]', (els) => els.map((e) => e.getAttribute('data-task')!));
    const before = await checkedNow();
    expect(before).toHaveLength(7 + extra);
    const open = page.locator('section [role=checkbox][aria-checked=false]');
    const first = open.first();
    const name = (await first.getAttribute('data-task'))!;
    const next = page.locator(`[data-task="${(await open.nth(1).getAttribute('data-task'))!}"]`);
    await first.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const box = (await first.boundingBox())!;
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    // Opening the group was a tap too. Where the page put both on the same spot, a tap within 0.4 s is that tap's double, and is
    // ignored (lib/secondTap.ts), so wait as long as a quick person does.
    await page.waitForTimeout(PERSON);
    // The first round: the tick closes the group, and the next action doesn't move under the finger.
    await page.touchscreen.tap(at.x, at.y);
    const yesButton = page.getByRole('dialog').getByRole('button', { name: 'Yes, Alhamdulillah' });
    const b = (await yesButton.boundingBox())!;
    const yes = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    const nextTop = (await next.boundingBox())!.y;
    await page.touchscreen.tap(yes.x, yes.y);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    // Where the page has room, the group closes and the next action stays where it was on the screen. Near the top of a tall
    // screen it stays open instead, as before, so that no tap is ever ignored.
    if ((await doneLine.getAttribute('aria-expanded')) === 'false') {
      await expect(next).toBeFocused();
      expect(Math.abs((await next.boundingBox())!.y - nextTop), 'the next action stays where it was').toBeLessThan(2);
    } else {
      expect(test.info().project.name, 'at 390 there is always room').not.toBe('390');
    }
    // Then the same rhythm, five more times.
    for (let i = 0; i < 5; i += 1) {
      await page.waitForTimeout(350);
      await page.touchscreen.tap(at.x, at.y);
      await page.waitForTimeout(350);
      if (await page.getByRole('dialog').isVisible()) await page.touchscreen.tap(yes.x, yes.y);
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
    // A quick tap may have folded the list or ticked the next action; none may have unticked anything.
    const listHead = page.getByRole('button', { name: /Today's actions/ });
    if ((await listHead.getAttribute('aria-expanded')) !== 'true') await listHead.click();
    if ((await doneLine.getAttribute('aria-expanded')) !== 'true') await doneLine.click();
    const after = await checkedNow();
    expect(before.concat(name).filter((x) => !after.includes(x)), 'unticked').toEqual([]);
  });
}
