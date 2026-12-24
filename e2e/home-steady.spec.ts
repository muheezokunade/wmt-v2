import { expect, test, type Page } from '@playwright/test';

/**
 * HOME-STEADY (#830): the home page draws its buttons before it knows whether sign-ups are open and whether there's an event.
 * On a slow line "Join WMT 2027" then jumped 55px, or changed places with the event, so a tap opened the wrong page.
 */
const EVENT = [{ key: 'goal-setting-night-2027', title: 'Goal-Setting Night', subline: '', starts_at: '2026-12-30T19:30:00Z', ends_at: '2026-12-30T21:30:00Z' }];
type Answers = { open: boolean; openAfter: number; eventAfter: number; event?: 'none' | 'fails' };

async function visit(page: Page, now: string, { open, openAfter, eventAfter, event }: Answers) {
  await page.clock.setFixedTime(new Date(now));
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  const wait = (ms: number) => new Promise((done) => { setTimeout(done, ms); });
  await page.route(/rpc\/season_open/, async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    await wait(openAfter);
    return route.fulfill({ json: open, headers: cors });
  });
  await page.route(/rpc\/public_events/, async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    await wait(eventAfter);
    return event === 'fails' ? route.abort() : route.fulfill({ json: event === 'none' ? [] : EVENT, headers: cors });
  });
  // Every place the Join button has been, and every place the event's has, from the first moment.
  await page.addInitScript(() => {
    const seen = { join: new Set<string>(), event: new Set<string>() };
    Object.assign(window, { seen });
    const look = () => {
      for (const [name, link] of [['join', '/join/2027'], ['event', '/events/goal-setting-night-2027']] as const) {
        const box = document.querySelector(`main section:first-child a[href="${link}"]:not(header a)`)?.getBoundingClientRect();
        if (box?.height && document.fonts.status === 'loaded') seen[name].add(`${Math.round(box.x)},${Math.round(box.y)}`);
      }
      requestAnimationFrame(look);
    };
    look();
  });
  await page.goto('/');
}
const places = (page: Page, name: 'join' | 'event') => page.evaluate((n) => [...(window as unknown as { seen: Record<string, Set<string>> }).seen[n]!], name);
const first = (page: Page) => page.locator('main section').first();

for (const [when, now, open] of [
  ['before the 30th, closed', '2026-12-26T12:00:00+01:00', false],
  ['launch night, open', '2026-12-30T21:00:00+01:00', true],
] as const) {
  for (const [order, openAfter, eventAfter] of [['sign-ups first', 300, 900], ['the event first', 900, 300]] as const) {
    test(`${when}, answered ${order}: neither button moves`, async ({ page }) => {
      await visit(page, now, { open, openAfter, eventAfter });
      const event = first(page).getByRole('link', { name: 'Goal-Setting Night' });
      const join = first(page).locator('a[href="/join/2027"]').last();
      await expect(join).toBeVisible();
      await expect(event).toBeVisible();
      await expect(join).toHaveText(open ? 'Join WMT 2027' : 'Opens 29 December');
      await page.waitForTimeout(900);
      expect(await places(page, 'join')).toHaveLength(1);
      expect(await places(page, 'event')).toHaveLength(1);
      // The order Muheez approved: the event leads until sign-ups open, then Join.
      const [a, b] = [(await join.boundingBox())!, (await event.boundingBox())!];
      expect(a.y === b.y ? a.x < b.x : a.y < b.y).toBe(open);
    });
  }
}

for (const event of ['none', 'fails'] as const) {
  test(`when the event's answer ${event === 'none' ? 'is none' : 'fails'}, no empty place stays`, async ({ page }) => {
    await visit(page, '2026-12-30T21:00:00+01:00', { open: true, openAfter: 100, eventAfter: 300, event });
    await expect(first(page).getByText('Goal-Setting Night')).toHaveCount(0);
    await expect(first(page).locator('a[href="/join/2027"]').last()).toBeVisible();
  });
}

test('after the Goal-Setting Night no place is kept', async ({ page }) => {
  await visit(page, '2027-01-04T12:00:00+01:00', { open: true, openAfter: 300, eventAfter: 600, event: 'none' });
  await page.waitForTimeout(900);
  expect(await places(page, 'join')).toHaveLength(1);
});

// SMALL-FOUR 3 (UX Auditor's Minor, #27): with no event, or when the event's answer fails, Join slides about 173px sideways on
// a tablet or a laptop: centred alone, not beside the event's place. Answered late, at 820 and 1440, before the 30th and on
// launch night. It does move today, so these are marked as expected to fail until the Reviewer chooses how it should stay
// (#830, 24 Dec): Playwright reports them if they start passing.
for (const [width, height] of [[820, 1180], [1440, 900]] as const) {
  for (const event of ['none', 'fails'] as const) {
    for (const [when, now, open] of [
      ['before the 30th', '2026-12-26T12:00:00+01:00', false],
      ['launch night', '2026-12-30T21:00:00+01:00', true],
    ] as const) {
      test(`SMALL-FOUR 3: ${width} wide, ${when}, the event's late answer ${event === 'none' ? 'is none' : 'fails'}: Join never moves`, async ({ page }) => {
        test.skip(test.info().project.name !== '390', 'sets its own sizes');
        test.fail(true, 'Join moves today; waiting for the Reviewer');
        await page.setViewportSize({ width, height });
        await visit(page, now, { open, openAfter: 200, eventAfter: 1500, event });
        const join = first(page).locator('a[href="/join/2027"]').last();
        await expect(join).toBeVisible();
        await expect(first(page).getByText('Goal-Setting Night')).toHaveCount(0, { timeout: 5000 });
        await page.waitForTimeout(600);
        expect(await places(page, 'join')).toHaveLength(1);
      });
    }
  }
}
