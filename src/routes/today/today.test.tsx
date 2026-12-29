import { prayerLocationKey } from '../../lib/prayerLocation';
import { finishLater, onboardingKey } from '../../lib/onboarding';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as ticks from '../../lib/ticks';
import { missItemsKey, type MissItem } from '../../lib/missed';
import { clockIn, hoursIn, myDayKey, score, taskHour, taskWhen, type MyDay } from '../../lib/today';
import { profileKey } from '../../lib/you';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

vi.mock('../../lib/ticks', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/ticks')>();
  // Offline: ticks stay in the queue, as on a phone with no signal.
  return { ...real, flushTicks: vi.fn().mockResolvedValue({ sent: 0, refused: [], offline: true }) };
});

beforeEach(() => window.localStorage.clear());
afterEach(() => vi.clearAllMocks());

// The day locks at 23:00 in Lagos (22:00 UTC); `now` is the server's clock at the read.
function day(overrides: Partial<MyDay> = {}, now = '2027-03-10T12:00:00Z'): MyDay {
  return {
    day: '2027-03-10',
    now,
    lock_at: '2027-03-10T22:00:00Z',
    time_zone: 'Africa/Lagos',
    standard_pct: 80,
    tasks: [
      { id: 't1', title: 'Pray Fajr on time', anchor: 'at_time', at_time: '05:20', must: true, goal_id: 'g1', pillar: 'faith', done: true },
      { id: 't2', title: "Read 2 pages of Qur'an", anchor: 'after_fajr', at_time: null, must: false, goal_id: 'g1', pillar: 'faith', done: false },
      { id: 't3', title: 'Walk 6,000 steps', anchor: 'evening', at_time: null, must: false, goal_id: 'g2', pillar: 'health', done: false },
    ],
    result: null,
    yesterday: null,
    stats: { coins: 46, xp: 2860, streak: 12, best_streak: 20 },
    week: { on_track: 3, closed: 3 },
    family: {
      id: 'f1',
      name: 'Ihsan',
      members: [
        { user_id: TEST_USER.id, first_name: 'Amina', me: true, buddy: false, pct: 33 },
        { user_id: 'u2', first_name: 'Halimah', me: false, buddy: true, pct: 100 },
        { user_id: 'u3', first_name: 'Yusuf', me: false, buddy: false, pct: null },
      ],
    },
    has_goals: true,
    plan_month: null,
    ...overrides,
  };
}

function open(data: MyDay) {
  const view = renderApp('/today');
  view.queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), data);
  return view;
}

/** TODAY-DONE: an action that's done is folded into the done row; open it (if it's closed) to read the action. */
function doneRow(name: RegExp) {
  const fold = screen.queryByRole('button', { name: /^\d+ done/ });
  if (fold?.getAttribute('aria-expanded') === 'false') act(() => { fold.click(); });
  return screen.getByRole('checkbox', { name });
}

describe('Today helpers', () => {
  it('scores like the day engine', () => {
    expect(score(4, 5, 80)).toEqual({ pct: 80, perfect: false, met: true, need: 0, mustOpen: false });
    expect(score(1, 3, 80)).toEqual({ pct: 33, perfect: false, met: false, need: 2, mustOpen: false });
    expect(score(3, 3, 80).perfect).toBe(true);
    expect(score(0, 0, 80)).toEqual({ pct: 0, perfect: false, met: false, need: 0, mustOpen: false });
  });

  it('an open MUST action means the day doesn\'t count yet, as the engine scores it (F-16 review)', () => {
    // 4 of 5 is 80%, but the one left is a MUST: the day engine closes it as missed.
    expect(score(4, 5, 80, 1)).toMatchObject({ pct: 80, met: false, mustOpen: true });
    expect(score(4, 5, 80, 0)).toMatchObject({ met: true, mustOpen: false });
    // A Space that switched the MUST rule off scores by the percentage alone.
    expect(score(4, 5, 80, 1, false)).toMatchObject({ met: true, mustOpen: false });
  });

  it('tells the time in the member’s own zone', () => {
    expect(clockIn('Africa/Lagos', new Date('2027-03-10T22:00:00Z'))).toBe('11:00pm');
    expect(clockIn('UTC', new Date('2027-03-11T00:00:00Z'))).toBe('midnight');
    expect(hoursIn('Africa/Lagos', new Date('2027-03-10T22:00:00Z'), '2027-03-10')).toBe(23);
    expect(hoursIn('UTC', new Date('2027-03-11T00:30:00Z'), '2027-03-10')).toBe(24.5);
    expect(taskWhen({ anchor: 'at_time', at_time: '05:20' })).toBe('5:20am');
    expect(taskWhen({ anchor: 'after_fajr', at_time: null })).toBe('Fajr');
  });
});

describe('Today (D-02)', () => {
  it('never says "on track" while a MUST action is open (F-16 review: the engine would score it missed)', async () => {
    const five = [
      { id: 'm1', title: 'Pray Fajr on time', anchor: 'at_time' as const, at_time: '05:20', must: true, goal_id: 'g1', pillar: 'faith' as const, done: false },
      ...['a', 'b', 'c', 'd'].map((x) => ({ id: x, title: `Action ${x}`, anchor: 'evening' as const, at_time: null, must: false, goal_id: 'g1', pillar: 'faith' as const, done: true })),
    ];
    open(day({ tasks: five }));
    expect(await screen.findByText('80')).toBeTruthy();
    expect(screen.queryByText(/· on track$/)).toBeNull();
    expect(screen.getByText('of today · tick your MUST action for the day to count')).toBeTruthy();
  });

  it('FAMILY-MUST: a family member at 80% or more with a MUST action open is not on track, and the strip says so', async () => {
    const base = day().family!;
    open(day({ family: { ...base, members: [base.members[0]!, { ...base.members[1]!, buddy: false, pct: 85, must_left: 1 }, base.members[2]!] } }));
    expect(await screen.findByText('Halimah: 1 MUST left')).toBeTruthy();
    expect(screen.getByText('0 of 3 on track')).toBeTruthy();
  });

  it('FAMILY-MUST: my own circle follows the same rule: 80% with my MUST open is not on track (Reviewer, 23 Dec)', async () => {
    const five = [
      { id: 'm1', title: 'Pray Fajr on time', anchor: 'at_time' as const, at_time: '05:20', must: true, goal_id: 'g1', pillar: 'faith' as const, done: false },
      ...['a', 'b', 'c', 'd'].map((x) => ({ id: x, title: `Action ${x}`, anchor: 'evening' as const, at_time: null, must: false, goal_id: 'g1', pillar: 'faith' as const, done: true })),
    ];
    const base = day().family!;
    const view = open(day({ tasks: five, family: { ...base, members: [base.members[0]!, { ...base.members[1]!, pct: 40 }, base.members[2]!] } }));
    expect(await screen.findByText('80')).toBeTruthy();
    expect(screen.getByText('0 of 3 on track')).toBeTruthy();
    // With the MUST done, the same 80% is on track.
    view.unmount();
    open(day({ tasks: five.map((t) => (t.must ? { ...t, done: false, must: false } : t)), family: { ...base, members: [base.members[0]!, { ...base.members[1]!, pct: 40 }, base.members[2]!] } }));
    expect(await screen.findByText('1 of 3 on track')).toBeTruthy();
  });

  it('FAMILY-MUST: my buddy’s card says it too, never "On track"', async () => {
    const base = day().family!;
    open(day({ family: { ...base, members: [base.members[0]!, { ...base.members[1]!, buddy: true, pct: 85, must_left: 1 }, { ...base.members[2]!, buddy: false }] } }));
    const card = within(await screen.findByRole('region', { name: 'Your buddy' }));
    // TODAY-BACK: the old row: the words under the name, the % on the right.
    expect(card.getByText('1 MUST left')).toBeTruthy();
    expect(card.getByText('85% today')).toBeTruthy();
    expect(card.queryByText(/On track/)).toBeNull();
  });

  it('FAMILY-MUST: when only my buddy has one left, their card says it and the family strip doesn’t repeat it', async () => {
    const base = day().family!;
    const buddy = { ...base.members[1]!, buddy: true, pct: 85, must_left: 1 };
    const view = open(day({ family: { ...base, members: [base.members[0]!, buddy, { ...base.members[2]!, buddy: false }] } }));
    expect(await screen.findByText('1 MUST left')).toBeTruthy();
    expect(screen.queryByText('Halimah: 1 MUST left')).toBeNull();
    expect(screen.getByText('0 of 3 on track')).toBeTruthy();
    // Someone else has one too: the strip counts both.
    view.unmount();
    open(day({ family: { ...base, members: [base.members[0]!, buddy, { ...base.members[2]!, buddy: false, pct: 85, must_left: 1 }] } }));
    expect(await screen.findByText('2 have a MUST left')).toBeTruthy();
  });

  it('shows the day: ring, stats, actions grouped by prayer, the family and the four round buttons (TODAY-BACK)', async () => {
    open(day());
    expect(await screen.findByText('33')).toBeTruthy();
    expect(screen.getByText('of today · 2 more for 80%')).toBeTruthy();
    expect(screen.getByText((_, el) => el?.tagName === 'P' && el.textContent === 'Wednesday 10 March · 2 to go')).toBeTruthy(); // TODAY-BACK: the old header
    expect(screen.getByText('12')).toBeTruthy();
    expect(screen.getByText('2,860')).toBeTruthy();
    expect(screen.getByText('Yellow')).toBeTruthy();
    expect(screen.getByText('1 of 3 done · locks 11:00pm')).toBeTruthy();
    // TODAY-DONE: what's done folds into one row, closed; below it only what's left, in its group.
    const fold = screen.getByRole('button', { name: /^1 done · Pray Fajr on time/ });
    expect(fold.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('checkbox', { name: /Pray Fajr on time/ })).toBeNull();
    // UI audit finding 21: grouped under headers, no time column.
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(expect.arrayContaining(['EVENING']));
    expect(screen.getAllByRole('checkbox').map((c) => c.getAttribute('aria-label'))).toEqual([
      "Read 2 pages of Qur'an, After Fajr", 'Walk 6,000 steps, Evening',
    ]);
    // Show opens it in place, ticked, with Hide.
    await userEvent.setup().click(fold);
    expect(fold.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('checkbox', { name: /Pray Fajr on time/ }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByText('MUST')).toBeTruthy();
    expect(fold.textContent).toContain('Hide');
    // The "Close your day" row is gone: the round button has it.
    expect(screen.queryByRole('link', { name: /Three short questions/ })).toBeNull();
    expect(screen.getByRole('link', { name: /^.+ · Your profile$/ }).getAttribute('href')).toBe('/you');
    expect(screen.getByText('1 of 3 on track')).toBeTruthy(); // Halimah; Yusuf hasn't consented
    expect(screen.getByRole('link', { name: /Ihsan family 1 of 3 on track.*Halimah.*Yusuf/ }).getAttribute('href')).toBe('/community/family');
    const quick = await screen.findByRole('navigation', { name: 'Quick actions' });
    expect([...quick.querySelectorAll('a')].map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Voice note', '/today/close'],
      ['Close your dayMuhasabah', '/today/close'],
      ['Family', '/community/family'],
      ["Qur'an", '/grow/quran/read?from=today'],
    ]);
  });

  it('the family: me, my buddy, then the rest by name; and mine is the figure on the dial once the day has closed', async () => {
    const base = day().family!;
    const who = (first_name: string, more = {}) => ({ user_id: first_name, first_name, me: false, buddy: false, pct: 50, ...more });
    open(day({ result: { status: 'met', pct: 92 } as never, family: { ...base, members: [who('Zaynab'), who('Hafsa'), who('Yusuf', { buddy: true }), who('Amina', { me: true, pct: 62 })] } }));
    const row = await screen.findByRole('link', { name: /^Ihsan family/ });
    expect(within(row).getAllByRole('img').map((c) => c.getAttribute('aria-label'))).toEqual(['You, on track', 'Yusuf, not yet', 'Hafsa, not yet', 'Zaynab, not yet']); // TODAY-BACK: the old words, no %
    // My own ring is orange in Dawn and Dusk, as in Community, but green when I'm on track (Reviewer, 24 Dec).
    expect(within(row).getAllByRole('img').map((c) => /(^|[ _])me([ _]|$)/.test(c.className))).toEqual([false, false, false, false]);
  });

  it('TODAY-DONE: everything done is one row; no group is left with nothing in it; nothing done, no row', async () => {
    const all = day();
    const view = open({ ...all, tasks: all.tasks.map((t) => ({ ...t, done: true })) });
    expect(await screen.findByRole('button', { name: /^3 done · Pray Fajr on time, Read 2 pages of Qur'an and Walk 6,000 steps/ })).toBeTruthy();
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    expect(screen.queryAllByRole('heading', { level: 3 })).toHaveLength(0);
    view.unmount();
    open({ ...all, tasks: all.tasks.map((t) => ({ ...t, done: false })) });
    expect(await screen.findAllByRole('checkbox')).toHaveLength(3);
    expect(screen.queryByRole('button', { name: /^\d+ done ·/ })).toBeNull();
  });

  it('a tick moves the ring at once and survives a refresh, even offline', async () => {
    const user = userEvent.setup();
    const first = open(day());
    await user.click(await screen.findByRole('checkbox', { name: /Read 2 pages/ }));
    await user.click(await screen.findByRole('button', { name: 'Yes, Alhamdulillah' })); // D-17: confirm first
    expect(screen.getByText('66')).toBeTruthy(); // 2 of 3, rounded down as the engine does
    // TODAY-DONE: it folds into the done row, which says it; a screen reader hears what's left.
    expect(screen.getByRole('button', { name: /^2 done · Pray Fajr on time and Read 2 pages/ })).toBeTruthy();
    expect(screen.getByText("Read 2 pages of Qur'an done, 1 left")).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('checkbox', { name: /Walk 6,000 steps/ }))); // the next one
    expect(ticks.flushTicks).toHaveBeenCalled();
    first.unmount();

    // A refresh: the server hasn't got the tick yet, but the queue still has it.
    open(day());
    expect(await screen.findByText('66')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /^2 done/ }));
    expect(screen.getByRole('checkbox', { name: /Read 2 pages/ }).getAttribute('aria-checked')).toBe('true');
  });

  it('TICK-STILL: a tick still waiting after 5 seconds moves no action: it stays with the done ones, and the line is under the list', async () => {
    const user = userEvent.setup();
    let now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => now);
    try {
      open(day());
      await user.click(await screen.findByRole('checkbox', { name: /Read 2 pages/ }));
      await user.click(await screen.findByRole('button', { name: 'Yes, Alhamdulillah' }));
      const openRows = () => screen.queryAllByRole('checkbox').filter((c) => !c.closest('[data-done-rows]')).map((c) => c.getAttribute('aria-label') ?? '');
      const before = openRows();
      expect(before.some((n) => /Read 2 pages/.test(n))).toBe(false);
      // Offline (flushTicks is mocked so): about 5 seconds later the tick is "waiting". The screen's clock moves once a second.
      now += 6000;
      await act(() => new Promise((done) => setTimeout(done, 1100)));
      const line = await screen.findByText('1 tick hasn’t reached us yet. Keep WMT open until they do.');
      expect(openRows()).toEqual(before);   // nothing came back into the list, so nothing below it moved
      expect(screen.queryByText('Waiting to send')).toBeNull();
      const last = screen.getByRole('checkbox', { name: /Walk 6,000 steps/ });
      expect(last.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();   // under the actions
      // The done row says it in its own line, and a screen reader hears it (Reviewer, 12:30).
      const doneRow = screen.getByRole('button', { name: /^2 done, 1 still sending/ });
      expect(doneRow.textContent).toContain('2 done · 1 sending');
    } finally {
      clock.mockRestore();
    }
  });

  it('TICK-STILL: when the first tick of the day is the one waiting, the done row is there: "1 done · 1 sending"', async () => {
    const user = userEvent.setup();
    let now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => now);
    try {
      const fresh = day();
      open({ ...fresh, tasks: fresh.tasks.map((t) => ({ ...t, done: false })) });
      await user.click(await screen.findByRole('checkbox', { name: /Read 2 pages/ }));
      await user.click(await screen.findByRole('button', { name: 'Yes, Alhamdulillah' }));
      expect(screen.getByRole('button', { name: /^1 done ·/ })).toBeTruthy();
      now += 6000;
      await act(() => new Promise((done) => setTimeout(done, 1100)));
      expect((await screen.findByRole('button', { name: /^1 done, 1 still sending/ })).textContent).toContain('1 done · 1 sending');
    } finally {
      clock.mockRestore();
    }
  });

  it('counts down the last hour on the one card', async () => {
    const user = userEvent.setup();
    open(day({}, '2027-03-10T21:29:30Z'));
    expect(await screen.findByText('Your actions lock in 30 minutes. 2 more for 80%.')).toBeTruthy();
    expect(screen.getByText('1 of 3 done · locks in 30 min')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Later' }));
    expect(screen.queryByText(/Your actions lock in/)).toBeNull();
  });

  it('after the lock, nothing can be ticked', async () => {
    // Until the result comes, the list is there but nothing in it can be ticked.
    const user = userEvent.setup();
    const view = open(day({}, '2027-03-10T22:05:00Z'));
    const row = await screen.findByRole('checkbox', { name: /Walk 6,000 steps/ });
    expect(row.getAttribute('aria-disabled')).toBe('true');
    await user.click(row);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Next' })).toBeNull();
    expect(screen.getByText('1 of 3 done · locked at 11:00pm')).toBeTruthy();
    expect(screen.getByText('Locked at 11:00pm. Your result comes in a few minutes.')).toBeTruthy();
    view.unmount();

    // Then what the day gave, what wasn't done, and tomorrow.
    const closed = open(day({ result: { status: 'met', pct: 80 } }, '2027-03-10T22:05:00Z'));
    closed.queryClient.setQueryData(['my-tomorrow', TEST_SPACE.id, TEST_USER.id], { day: '2027-03-11', first_day: false, tasks: day().tasks });
    const card = await screen.findByRole('region', { name: 'How today closed' });
    expect(card.textContent).toBe("Today countedDay 12 in a row, alhamdulillah+10 XP and +1 coin. You now have 46 coins, to cover a voice note or a donation you owe.");
    // TODAY-BACK: the list stays, closed: what wasn't done is there, unticked, and nothing can be ticked.
    expect(screen.getAllByRole('checkbox').every((c) => c.getAttribute('aria-disabled') === 'true')).toBe(true);
    expect(screen.getByRole('checkbox', { name: /Walk 6,000 steps/ }).getAttribute('aria-checked')).toBe('false');
    const next = screen.getByRole('region', { name: 'Tomorrow' });
    expect(within(next).getByText('TOMORROW · THURSDAY 11 MARCH')).toBeTruthy();
    expect(within(next).getByText('3 actions')).toBeTruthy();
    await user.click(within(next).getByRole('button', { name: "See tomorrow's plan" }));
    expect(within(next).getAllByRole('listitem')).toHaveLength(3);
  });

  it('MISS-REASON: a missed day says why the close made it one', async () => {
    const locked = '2027-03-10T22:05:00Z';
    // Exactly 80%, with a MUST left undone: not "under 80%".
    let view = open(day({ result: { status: 'missed', pct: 80, reason: 'must' } }, locked));
    expect(await screen.findByText('A MUST not done: a missed day.')).toBeTruthy();
    expect(screen.queryByText(/Under 80%/)).toBeNull();
    view.unmount();

    view = open(day({ result: { status: 'missed', pct: 100, reason: 'overdue' } }, locked));
    expect(await screen.findByText('Something overdue: a missed day.')).toBeTruthy();
    view.unmount();

    view = open(day({ result: { status: 'missed', pct: 79, reason: 'under' } }, locked));
    expect(await screen.findByText('Under 80%: a missed day.')).toBeTruthy();
    view.unmount();

    // A database without the reason yet: never claim "under" at exactly the standard.
    open(day({ result: { status: 'missed', pct: 80 } }, locked));
    expect(await screen.findByText('A missed day.')).toBeTruthy();
  });

  it('asks for a plan in the month-end window, and a first goal when there is none', async () => {
    const view = open(day({ plan_month: '2027-04-01' }));
    expect(await screen.findByText('Plan April: keep, change or drop your goals by noon on the 1st.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Plan April' }).getAttribute('href')).toBe('/goals/plan');
    view.unmount();

    // GOALS-CARRY: they're already in April as they were, and on the 1st the plan is open until noon.
    const carried = open(day({ plan_month: '2027-03-01', plan_carried: true }));
    expect(await screen.findByText('Your goals carry on into March. Change or drop them by noon today.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'See my March plan' }).getAttribute('href')).toBe('/goals/plan');
    carried.unmount();

    open(day({ has_goals: false, tasks: [] }));
    expect(await screen.findByText('You have no goals for March yet. Add one: its actions start tomorrow.')).toBeTruthy();
    expect(screen.getByText('Add a goal and its daily actions show here.')).toBeTruthy();
  });

  it('puts an overdue missed-day item first and pauses ticking (D-05)', async () => {
    const view = open(day());
    const overdue: MissItem = {
      id: 'i1', space_id: TEST_SPACE.id, owner_id: TEST_USER.id, member_id: TEST_USER.id, day: '2027-03-09', kind: 'reflection_note',
      due_at: '2027-03-10T08:00:00Z', min_seconds: 300, amount_kobo: null, status: 'open', note: null, submitted_at: null,
      member: { first_name: 'Amina', gender: 'sister' },
    };
    view.queryClient.setQueryData(missItemsKey(TEST_SPACE.id, TEST_USER.id), [overdue]);
    expect(await screen.findByText('Your voice note for Tue 9 Mar is overdue. Send it to tick again.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Send voice note' }).getAttribute('href')).toBe('/today/item/i1');
    expect(screen.queryByRole('button', { name: 'Later' })).toBeNull();
    expect(screen.getByRole('checkbox', { name: /Walk 6,000 steps/ }).getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByText(/paused until your overdue item is done/)).toBeTruthy();
    // NOTES-ON-WHATSAPP: the missed-day film shows recording in the app, so it's hidden while notes go on WhatsApp.
    expect(screen.queryByRole('button', { name: /^Watch how/ })).toBeNull();
  });

  it('B-02: my missed day with its deadline is above Today\'s actions, where the overdue card goes, and only there', async () => {
    const view = open(day());
    const due: MissItem = {
      id: 'i2', space_id: TEST_SPACE.id, owner_id: TEST_USER.id, member_id: TEST_USER.id, day: '2027-03-09', kind: 'reflection_note',
      due_at: '2027-03-11T08:00:00Z', min_seconds: 300, amount_kobo: null, status: 'open', note: null, submitted_at: null,
      member: { first_name: 'Amina', gender: 'sister' },
    };
    view.queryClient.setQueryData(missItemsKey(TEST_SPACE.id, TEST_USER.id), [due]);
    const card = await screen.findByRole('region', { name: 'Next step' });
    expect(card.textContent).toMatch(/^You missed yesterday\./);
    expect(screen.getAllByText(/^You missed yesterday\./)).toHaveLength(1);
    const list = screen.getByRole('button', { name: /Today.s actions/ });
    expect(card.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(card).getByRole('button', { name: 'Later' })).toBeTruthy();
  });

  it('N-26: after the lock my own face says how the day ended, not "not yet"', async () => {
    const view = open(day({ result: { status: 'met', pct: 80 } as never }, '2027-03-10T22:05:00Z'));
    let row = await screen.findByRole('link', { name: /^Ihsan family/ });
    expect(within(row).getAllByRole('img')[0]!.getAttribute('aria-label')).toBe('You, on track, counted');
    expect(within(row).getByText('counted')).toBeTruthy();
    view.unmount();
    const missed = open(day({ result: { status: 'missed', pct: 33, reason: 'under' } as never }, '2027-03-10T22:05:00Z'));
    row = await screen.findByRole('link', { name: /^Ihsan family/ });
    expect(within(row).getAllByRole('img')[0]!.getAttribute('aria-label')).toBe('You, missed');
    missed.unmount();
    // Locked, before the result comes: not "not yet" either.
    open(day({}, '2027-03-10T22:05:00Z'));
    row = await screen.findByRole('link', { name: /^Ihsan family/ });
    expect(within(row).getAllByRole('img')[0]!.getAttribute('aria-label')).toBe('You, not yet, locked');
    expect(within(row).getByText('locked')).toBeTruthy();
  });

  it('P-08: after the lock the dial no longer says "+1 coin"; the card under it says what coins are for', async () => {
    open(day({ result: { status: 'met', pct: 80 } as never }, '2027-03-10T22:05:00Z'));
    expect(await screen.findByText('The day counted · +10 XP')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'How today closed' }).textContent).toMatch(/to cover a voice note or a donation you owe\.$/);
  });

  it('puts the prayers on the arc once a city is set (G-17)', async () => {
    const view = open(day());
    view.queryClient.setQueryData(['profile', TEST_USER.id], {
      id: TEST_USER.id, first_name: 'Amina', gender: 'sister', time_zone: 'Africa/Lagos', family_visibility_at: null,
      deletion_requested_at: null, created_at: '', prayer_city: 'Lagos', prayer_country: 'Nigeria', prayer_method: 3,
    });
    view.queryClient.setQueryData(['prayer-times', 'lagos|nigeria|3', '2027-03-10'], {
      day: '2027-03-10', fajr: '05:31', dhuhr: '12:38', asr: '15:58', maghrib: '18:42', isha: '19:51', stale: false,
    });
    expect(await screen.findByText('5:31am')).toBeTruthy(); // Fajr
    expect(screen.getByText('Maghrib')).toBeTruthy();
    expect(screen.getByText('Isha')).toBeTruthy();
    expect(screen.getByText('7:51pm')).toBeTruthy();
  });

  it('puts a London city\'s prayers on a Lagos member\'s clock, and says the zones differ (audit, 6 Dec)', async () => {
    const view = open(day());
    view.queryClient.setQueryData(['profile', TEST_USER.id], {
      id: TEST_USER.id, first_name: 'Amina', gender: 'sister', time_zone: 'Africa/Lagos', family_visibility_at: null,
      deletion_requested_at: null, created_at: '', prayer_city: 'London', prayer_country: 'UK', prayer_method: 3,
    });
    view.queryClient.setQueryData(['prayer-times', 'london|uk|3', '2027-03-10'], {
      day: '2027-03-10', fajr: '05:03', dhuhr: '12:12', asr: '15:10', maghrib: '17:58', isha: '19:31', stale: false, tz: 'Europe/London',
    });
    expect(await screen.findByText('6:03am')).toBeTruthy(); // Fajr, on Lagos time
    expect(screen.getByRole('note').textContent).toMatch(/prayer city is on Europe\/London time; your day runs on Africa\/Lagos/);
  });

  it('says when prayer times are from an earlier day (audit, 6 Dec)', async () => {
    const view = open(day());
    view.queryClient.setQueryData(['profile', TEST_USER.id], {
      id: TEST_USER.id, first_name: 'Amina', gender: 'sister', time_zone: 'Africa/Lagos', family_visibility_at: null,
      deletion_requested_at: null, created_at: '', prayer_city: 'Lagos', prayer_country: 'Nigeria', prayer_method: 3,
    });
    view.queryClient.setQueryData(['prayer-times', 'lagos|nigeria|3', '2027-03-10'], {
      day: '2027-03-09', fajr: '05:31', dhuhr: '12:38', asr: '15:58', maghrib: '18:42', isha: '19:51', stale: true,
    });
    expect(await screen.findByText(/Prayer times from 2027-03-09: today.s couldn.t load/)).toBeTruthy();
  });

  // PLACE-NOT-FOUND (Reviewer #830 16:12): a city the service can't find says so; offline keeps today's words.
  it.each([
    ['a city it can\'t find', () => Promise.resolve(Response.json({ code: 400, data: 'Unable to find the city.' }, { status: 400 })), /We can.t find prayer times for Lagoss\. Check your city in Settings\./],
    ['offline', () => Promise.reject(new TypeError('Failed to fetch')), /Prayer times couldn.t load\. They.ll show when you.re back online\./],
  ])('PLACE-NOT-FOUND: %s', async (_, answer, words) => {
    vi.stubGlobal('fetch', (url: string) => (String(url).includes('aladhan') ? answer() : Promise.reject(new Error('not in this test'))));
    const view = open(day());
    view.queryClient.setQueryData(['profile', TEST_USER.id], {
      id: TEST_USER.id, first_name: 'Amina', gender: 'sister', time_zone: 'Africa/Lagos', family_visibility_at: null,
      deletion_requested_at: null, created_at: '', prayer_city: 'Lagoss', prayer_country: 'Nigeria', prayer_method: 3,
    });
    const note = await screen.findByText((_, el) => el?.tagName === 'P' && words.test(el.textContent ?? ''), {}, { timeout: 5000 });
    if (String(words).includes('Settings')) expect(note.querySelector('a')?.getAttribute('href')).toBe('/you/settings');
    vi.unstubAllGlobals();
  }, 10_000);

  it('PLACE-NOT-FOUND: a place from "Use my location" has no city to correct, so it keeps the usual line (Reviewer 17:03)', async () => {
    vi.stubGlobal('fetch', (url: string) => (String(url).includes('aladhan')
      ? Promise.resolve(Response.json({ code: 400, data: 'Unable to find the place.' }, { status: 400 })) : Promise.reject(new Error('not in this test'))));
    const view = open(day());
    view.queryClient.setQueryData(prayerLocationKey(TEST_USER.id), { lat: 6.45, lng: 3.39, label: 'Near you', tz: null });
    view.queryClient.setQueryData(['profile', TEST_USER.id], {
      id: TEST_USER.id, first_name: 'Amina', gender: 'sister', time_zone: 'Africa/Lagos', family_visibility_at: null,
      deletion_requested_at: null, created_at: '', prayer_city: null, prayer_country: null, prayer_method: 3,
    });
    expect(await screen.findByText(/Prayer times couldn.t load\. They.ll show when you.re back online\./, {}, { timeout: 5000 })).toBeTruthy();
    expect(screen.queryByText(/We can.t find prayer times/)).toBeNull();
    vi.unstubAllGlobals();
  }, 10_000);

  it('keeps unsent ticks for the right member and day only', () => {
    act(() => {
      ticks.queueTick({ userId: 'someone-else', taskId: 't2', day: '2027-03-10', done: true });
      ticks.queueTick({ userId: TEST_USER.id, taskId: 't2', day: '2027-03-09', done: true });
    });
    expect(ticks.pendingFor(TEST_USER.id, '2027-03-10').size).toBe(0);
  });
});

describe('A family member needs you (D-13)', () => {
  it('puts a quiet family member on the one card, with the way to the family', async () => {
    const view = open(day({ has_goals: true }));
    view.queryClient.setQueryData(['family-space', TEST_SPACE.id, TEST_USER.id], {
      id: 'f1', name: 'Ihsan', target: 80, week_pct: 70,
      members: [
        { user_id: TEST_USER.id, first_name: 'Amina', me: true, buddy: false, pct: 33, quiet_days: null },
        { user_id: 'u3', first_name: 'Zainab', me: false, buddy: false, pct: 0, quiet_days: 3 },
      ],
    });
    expect(await screen.findByText('Zainab has been quiet for 3 days. A nudge can help.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open family' }).getAttribute('href')).toBe('/community/family');
  });
});

describe('Built-in salah (D-14, Dec-38)', () => {
  const prayer = (id: string, title: string, builtin: 'fajr' | 'asr', anchor: 'after_fajr' | 'after_asr') =>
    ({ id, title, anchor, at_time: null, must: false, goal_id: null, pillar: 'faith' as const, done: false, builtin });
  const salahDay = () => day({ tasks: [...day().tasks, prayer('p1', 'Fajr', 'fajr', 'after_fajr'), prayer('p4', 'Asr', 'asr', 'after_asr')] });
  const prayers = { fajr: 5.5, dhuhr: 13.1, asr: 16.4, maghrib: 18.9, isha: 20.1 };

  it('puts each prayer at its own time, just before what comes after it', () => {
    expect(taskHour({ anchor: 'after_asr', at_time: null, builtin: 'asr' }, prayers)).toBe(16.4);
    expect(taskHour({ anchor: 'after_asr', at_time: null }, prayers)).toBeCloseTo(16.65);
    expect(taskWhen({ anchor: 'after_asr', at_time: null, builtin: 'asr' }, prayers)).toBe('4:24pm');
    expect(taskWhen({ anchor: 'after_asr', at_time: null, builtin: 'asr' })).toBe('Salah');
  });

  it('shows the five with a "What\'s this?", and nothing for sisters to a brother', async () => {
    const user = userEvent.setup();
    const view = open(salahDay());
    view.queryClient.setQueryData(profileKey(TEST_USER.id), { id: TEST_USER.id, first_name: 'Yusuf', gender: 'brother', time_zone: 'Africa/Lagos' });
    expect(await screen.findByRole('checkbox', { name: /Asr/ })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'About the five prayers' }));
    expect(screen.getByRole('dialog', { name: 'The five prayers' })).toBeTruthy();
    expect(screen.getByText(/they count toward your day like any action/)).toBeTruthy();
    expect(screen.queryByText(/Not praying these days/)).toBeNull();
    expect(screen.queryByRole('switch', { name: /Excused days/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Start excused days' })).toBeNull();
  });

  it('for a sister: one line with its button, and Excused days relabels the five (EXCUSED-2: on her account)', async () => {
    const view = open(salahDay());
    view.queryClient.setQueryData(profileKey(TEST_USER.id), { id: TEST_USER.id, first_name: 'Amina', gender: 'sister', time_zone: 'Africa/Lagos' });
    expect(await screen.findByText('Not praying these days?')).toBeTruthy(); // N-32
    expect(screen.getByRole('button', { name: 'Start excused days' })).toBeTruthy();
    expect(screen.queryByRole('checkbox', { name: /Remember Allaah/ })).toBeNull();
    // EXCUSED-2: once her account has excused days, the five read "Remember Allaah"; other actions are unchanged.
    view.queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), { ...salahDay(), excused: { ends_on: '2027-03-13' } });
    expect(await screen.findByRole('checkbox', { name: /^Remember Allaah, Asr time/ })).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: /Walk 6,000 steps/ })).toBeTruthy();
  });
});


describe('An empty day previews tomorrow (D-16)', () => {
  const ANCHOR = { fajr: 'after_fajr', dhuhr: 'after_zuhr', asr: 'after_asr', maghrib: 'after_maghrib', isha: 'after_isha' } as const;
  const salah = (key: 'fajr' | 'dhuhr' | 'asr' | 'maghrib' | 'isha', title: string) => ({
    id: `s-${key}`, title, anchor: ANCHOR[key], at_time: null, must: false, goal_id: null, pillar: 'faith' as const, done: false, builtin: key,
  });
  const tomorrow = (first_day: boolean) => ({
    day: '2027-03-11',
    first_day,
    tasks: [
      { id: 'w', title: 'Walk 20 minutes', anchor: 'at_time' as const, at_time: '06:30', must: false, goal_id: 'g2', pillar: 'health' as const, done: false },
      salah('fajr', 'Fajr'), salah('dhuhr', 'Dhuhr'), salah('asr', 'Asr'), salah('maghrib', 'Maghrib'), salah('isha', 'Isha'),
    ],
  });
  function openEmpty(first_day: boolean, family: MyDay['family'] = null) {
    const view = open(day({ tasks: [], family, stats: { coins: 0, xp: 0, streak: 0, best_streak: 0 } }));
    view.queryClient.setQueryData(['my-tomorrow', TEST_SPACE.id, TEST_USER.id], tomorrow(first_day));
    view.queryClient.setQueryData(profileKey(TEST_USER.id), { id: TEST_USER.id, first_name: 'Muheez', gender: 'brother', time_zone: 'Africa/Lagos' });
    return view;
  }

  it('welcomes a new member and lists tomorrow’s plan in time order, saying "starts tomorrow" once', async () => {
    openEmpty(true);
    const user = userEvent.setup();
    const welcome = await screen.findByRole('heading', { name: 'Welcome, Muheez. You start tomorrow.' });
    expect(screen.getByText('6 actions are waiting. Nothing to tick today.')).toBeTruthy();
    expect(screen.getByText('actions tomorrow')).toBeTruthy();
    expect(screen.getByText('6')).toBeTruthy();
    // TODAY-BACK: the whole plan, as before; the welcome's button takes her to it.
    expect(screen.getAllByRole('listitem')).toHaveLength(6);
    await user.click(screen.getByRole('button', { name: "See tomorrow's plan" }));
    const rows = screen.getByRole('list', { name: "Tomorrow's actions" }).querySelectorAll('li');
    expect([...rows].map((r) => r.textContent)).toEqual([
      'Fajr', '6:30amWalk 20 minutes', 'Dhuhr', 'Asr', 'Maghrib', 'Isha',
    ]);
    expect(screen.queryAllByText(/start(s)? tomorrow/)).toHaveLength(1);
    expect(screen.queryByText('0%')).toBeNull();
    // SALAH-LOC: the prompt offers "Use my location", or a city.
    expect(screen.getByText('See prayer times on your day')).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Use my location' })).toBeTruthy(); // its file comes a moment after the page
    expect(screen.getByRole('link', { name: /Or add your city/ }).getAttribute('href')).toBe('/you/settings');
    expect(screen.getByText("You'll be placed within 24 hours. We'll tell you when they're ready.")).toBeTruthy();
    // The welcome comes right under the dial, before her buddy and the plan: not a screen and a half down.
    const follows = (el: Element) => Boolean(welcome.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(screen.getByRole('region', { name: 'Your buddy and family' }))).toBe(true);
    expect(follows(screen.getByText('Tomorrow · Thursday 11 March'))).toBe(true);
    expect(follows(screen.getByText('actions tomorrow'))).toBe(false);
    expect(screen.queryByRole('region', { name: 'Next step' })).toBeNull();
  });

  // DAY-ONE: the close writes a result for this day too, moments after the lock, and the welcome used to go then.
  it.each([true, false])('once the day has closed with nothing to do, it reads as before (first day: %s)', async (first) => {
    const view = openEmpty(first);
    view.queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), day({
      now: '2027-03-10T22:20:00Z', tasks: [], family: null, result: { status: 'no_tasks', pct: 0 }, stats: { coins: 0, xp: 0, streak: 0, best_streak: 0 },
    }));
    expect(await screen.findByText('actions tomorrow')).toBeTruthy();
    expect(screen.queryAllByRole('heading', { name: 'Welcome, Muheez. You start tomorrow.' })).toHaveLength(first ? 1 : 0);
    expect(screen.queryByText(/0 of 0|your result comes|closed at|^Closes/)).toBeNull();
  });

  it('after the first day: the plan, no welcome, no family promise', async () => {
    openEmpty(false);
    expect(await screen.findByText('actions tomorrow')).toBeTruthy();
    expect(screen.queryByText(/Welcome, Muheez/)).toBeNull();
    expect(screen.queryByText(/placed within 24 hours/)).toBeNull();
  });

  it('RULES-FIRST: before the rules are accepted it says when Day 1 comes, and never "tomorrow"', async () => {
    finishLater(TEST_SPACE.id);
    const view = open(day({ tasks: [], family: null, has_goals: false, rules_first: true }));
    view.queryClient.setQueryData(['my-tomorrow', TEST_SPACE.id, TEST_USER.id], { day: '2027-03-11', first_day: true, tasks: day().tasks });
    view.queryClient.setQueryData(['profile', TEST_USER.id], {
      id: TEST_USER.id, first_name: 'Amina', gender: 'sister', time_zone: 'Africa/Lagos', family_visibility_at: null,
    });
    view.queryClient.setQueryData(onboardingKey(TEST_SPACE.id, TEST_USER.id), { step: 3, focus: [], blockers: [], completed_at: null });
    expect(await screen.findByText(/Your first day starts the day after you accept the rules/)).toBeTruthy();
    const finish = screen.getByRole('link', { name: 'Finish setting up' });
    expect(finish.getAttribute('href')).toBe('/welcome/3');
    expect(finish.className).toMatch(/primary/); // NEW-TODAY: under the dial, where the first-day welcome is, so there's no Later
    expect(screen.getAllByText(/Finish setting up/)).toHaveLength(1);
    expect(screen.getByText('Nothing counts yet.')).toBeTruthy();
    expect(screen.queryByText('3'), 'how many actions tomorrow has').toBeNull();
    expect(screen.getByText('Your actions show here from your first day.')).toBeTruthy();
    expect(screen.queryByText(/clos(es|ing)/i), 'nothing closes on a day that does not count').toBeNull();
    expect(screen.queryByRole('region', { name: /ticking closes/ })).toBeNull();
    expect(screen.queryByText('Start excused days')).toBeNull();
    expect(screen.queryByText('Walk 6,000 steps')).toBeNull();
    expect(screen.queryByText(/tomorrow/i)).toBeNull();
  });

  it('FIRST-MINUTES: who put the last steps off after accepting the rules can still finish setting up from the welcome', async () => {
    const at = (completed_at: string | null) => ({ step: 6, focus: [], blockers: [], completed_at });
    finishLater(TEST_SPACE.id);
    const view = openEmpty(true);
    act(() => { view.queryClient.setQueryData(onboardingKey(TEST_SPACE.id, TEST_USER.id), at(null)); });
    await screen.findByRole('heading', { name: 'Welcome, Muheez. You start tomorrow.' });
    const finish = await screen.findByRole('link', { name: 'Finish setting up' });
    expect(finish.getAttribute('href')).toBe('/welcome/6');
    expect(finish.className).toMatch(/primary/);
    expect(screen.getByRole('button', { name: "See tomorrow's plan" }).className).not.toMatch(/primary/);
    act(() => { view.queryClient.setQueryData(onboardingKey(TEST_SPACE.id, TEST_USER.id), at('2027-03-10T10:00:00Z')); });
    await waitFor(() => expect(screen.queryByText(/Finish setting up/)).toBeNull());
    expect(screen.getByRole('button', { name: "See tomorrow's plan" }).className).toMatch(/primary/);
  });

  it('shows the family once there is one', async () => {
    openEmpty(true, { id: 'f1', name: 'Ihsan', members: [{ user_id: TEST_USER.id, first_name: 'Muheez', me: true, buddy: false, pct: null }] });
    expect(await screen.findByText('Ihsan family')).toBeTruthy();
    expect(screen.queryByText(/placed within 24 hours/)).toBeNull();
  });
});
describe("Jumu'ah and Taraweeh (D-19, Dec-43)", () => {
  const withCity = (view: ReturnType<typeof open>, date: string) => {
    view.queryClient.setQueryData(['profile', TEST_USER.id], {
      id: TEST_USER.id, first_name: 'Yusuf', gender: 'brother', time_zone: 'Africa/Lagos', family_visibility_at: null,
      deletion_requested_at: null, created_at: '', prayer_city: 'Lagos', prayer_country: 'Nigeria', prayer_method: 3,
    });
    view.queryClient.setQueryData(['prayer-times', 'lagos|nigeria|3', date], {
      day: date, fajr: '05:31', dhuhr: '12:38', asr: '15:58', maghrib: '18:42', isha: '19:51', stale: false,
    });
  };
  const taraweeh = { id: 'tw', title: 'Taraweeh', anchor: 'after_isha' as const, at_time: null, must: false, goal_id: null,
    pillar: 'faith' as const, done: false, builtin: 'taraweeh' as const, bonus: true };

  it("on a Friday the arc says Jumu'ah at Dhuhr time; on another day, Dhuhr", async () => {
    const friday = open(day({ day: '2027-03-12', lock_at: '2027-03-12T22:00:00Z' }, '2027-03-12T12:00:00Z'));
    withCity(friday, '2027-03-12');
    expect(await screen.findByText("Jumu'ah")).toBeTruthy();
    expect(screen.queryByText('Dhuhr')).toBeNull();
    friday.unmount();

    const wednesday = open(day());
    withCity(wednesday, '2027-03-10');
    expect(await screen.findByText('Dhuhr')).toBeTruthy();
    expect(screen.queryByText("Jumu'ah")).toBeNull();
  });

  it('NEWCOMERS: a practice day says so, not "2 more for 80%", "Lock" or "locks in 20 min" (Reviewer, #830 25 Dec)', async () => {
    open(day({ first_day: '2027-03-12' }, '2027-03-10T21:40:00Z'));   // 22:40 in Lagos, 20 minutes before the lock
    expect(await screen.findByText('of today · Practice day')).toBeTruthy();
    expect(screen.queryByText('of today · 2 more for 80%')).toBeNull();
    expect(screen.getByText(/1 of 3 done · practice day/)).toBeTruthy();
    expect(screen.queryByText(/Your actions lock in/)).toBeNull();
    expect(screen.queryByText('Lock')).toBeNull();
  });

  it('on a Ramadan day, Taraweeh only shows after Isha (Dec-43, audit 6 Dec)', async () => {
    open(day({ bonus: [taraweeh] }));   // noon
    expect(await screen.findByText('of today · 2 more for 80%')).toBeTruthy();
    expect(screen.queryByRole('checkbox', { name: /Taraweeh/ })).toBeNull();
  });

  it('on a Ramadan night, Taraweeh is a bonus: ticked after a confirm, never in the count', async () => {
    const user = userEvent.setup();
    open(day({ bonus: [taraweeh] }, '2027-03-10T20:30:00Z'));   // 21:30 in Lagos, after Isha
    const row = await screen.findByRole('checkbox', { name: /Taraweeh/ });
    expect(row.textContent).toContain('Bonus');
    expect(screen.getByText("Taraweeh is a Ramadan bonus. It doesn't count toward your day.")).toBeTruthy();
    expect(screen.getByText('of today · 2 more for 80%')).toBeTruthy();
    await user.click(row);
    await user.click(await screen.findByRole('button', { name: 'Yes, Alhamdulillah' }));
    // TODAY-DONE: done, it folds away with the rest, and the ring stays.
    await user.click(screen.getByRole('button', { name: /^2 done/ }));
    expect(screen.getByRole('checkbox', { name: /Taraweeh/ }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByText('33')).toBeTruthy(); // the ring hasn't moved
    expect(screen.getByText('of today · 2 more for 80%')).toBeTruthy();
    expect(ticks.pendingFor(TEST_USER.id, '2027-03-10').get('tw')).toBe(true);
  });

  it('on an ordinary night there is no Taraweeh row', async () => {
    open(day());
    expect(await screen.findByRole('checkbox', { name: /Walk 6,000 steps/ })).toBeTruthy();
    expect(screen.queryByRole('checkbox', { name: /Taraweeh/ })).toBeNull();
    expect(screen.queryByText(/Ramadan bonus/)).toBeNull();
  });

  it('places Taraweeh after Isha', () => {
    const prayers = { fajr: 5.5, dhuhr: 13.1, asr: 16.4, maghrib: 18.9, isha: 20.1 };
    expect(taskHour(taraweeh, prayers)).toBeCloseTo(20.6);
    expect(taskHour(taraweeh, prayers)).toBeGreaterThan(taskHour({ anchor: 'after_isha', at_time: null }, prayers));
    expect(taskWhen(taraweeh, prayers)).toBe('Night');
  });
});

describe('Confirm before a tick or untick (D-17, Dec-39)', () => {
  it('asks before a tick; "Not yet" and Escape change nothing; "Yes, Alhamdulillah" ticks', async () => {
    const user = userEvent.setup();
    open(day());
    await user.click(await screen.findByRole('checkbox', { name: /Read 2 pages/ }));
    const sheet = screen.getByRole('dialog', { name: 'Are you sure?' });
    expect(sheet.textContent).toContain("We don't see what you do in private, but Allaah sees you.");
    expect(sheet.textContent).toContain("Did you complete Read 2 pages of Qur'an to the required standard?");
    expect(document.activeElement?.textContent).toBe('Yes, Alhamdulillah');
    await user.click(screen.getByRole('button', { name: 'Not yet' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('33')).toBeTruthy();
    expect(ticks.flushTicks).not.toHaveBeenCalledWith(expect.anything(), expect.anything());

    await user.click(screen.getByRole('checkbox', { name: /Read 2 pages/ }));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('33')).toBeTruthy();

    await user.click(screen.getByRole('checkbox', { name: /Read 2 pages/ }));
    await user.click(await screen.findByRole('button', { name: 'Yes, Alhamdulillah' }));
    expect(screen.getByText('66')).toBeTruthy();
  });

  it('asks before an untick; "Keep it checked" keeps it; "Yes, uncheck it" unticks', async () => {
    const user = userEvent.setup();
    open(day());
    await user.click(await screen.findByRole('button', { name: /^1 done/ })); // TODAY-DONE: a wrong tick is found here
    await user.click(await screen.findByRole('checkbox', { name: /Pray Fajr on time/ }));
    const sheet = screen.getByRole('dialog', { name: 'Uncheck this task?' });
    expect(sheet.textContent).toContain("This will remove Pray Fajr on time from today's completed tasks and may lower your percentage.");
    await user.click(screen.getByRole('button', { name: 'Keep it checked' }));
    expect(screen.getByText('33')).toBeTruthy();
    await user.click(screen.getByRole('checkbox', { name: /Pray Fajr on time/ }));
    await user.click(await screen.findByRole('button', { name: 'Yes, uncheck it' }));
    expect(screen.getByText('0')).toBeTruthy();
    // Back in its group with the others, the keyboard on it; the done row has gone with nothing in it.
    expect(screen.getByText('Pray Fajr on time not done, 3 left')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^\d+ done ·/ })).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('checkbox', { name: /Pray Fajr on time/ })));
  });

  it('UNTICK: a tap on the row just ticked waits 1.5 seconds, and the sheet leads with "Keep it checked"', async () => {
    const user = userEvent.setup();
    let now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => now);
    try {
      open(day());
      await user.click(await screen.findByRole('button', { name: /^1 done/ }));
      await user.click(screen.getByRole('checkbox', { name: /Read 2 pages/ }));
      await user.click(await screen.findByRole('button', { name: 'Yes, Alhamdulillah' }));
      // c609: the keyboard moves to the next action one frame after the tick; a person can't tap again before that.
      await waitFor(() => expect(document.activeElement?.textContent ?? '').toContain('Walk 6,000 steps'));
      // DONE-CLOSES: the tick folded it away; "Show" brings it back.
      await user.click(screen.getByRole('button', { name: /^2 done/ }));
      expect(screen.getByRole('checkbox', { name: /Read 2 pages/ }).getAttribute('aria-checked')).toBe('true');
      now += 600;
      await user.click(screen.getByRole('checkbox', { name: /Read 2 pages/ }));
      expect(screen.queryByRole('dialog')).toBeNull();
      now += 1000;
      await user.click(screen.getByRole('checkbox', { name: /Read 2 pages/ }));
      const sheet = await screen.findByRole('dialog', { name: 'Uncheck this task?' });
      const buttons = Array.from(sheet.querySelectorAll('button')).map((b) => b.textContent);
      expect(buttons.indexOf('Keep it checked')).toBeLessThan(buttons.indexOf('Yes, uncheck it'));
      await waitFor(() => expect(document.activeElement?.textContent).toBe('Keep it checked'));
      await user.keyboard('{Enter}');
      expect(screen.getByRole('checkbox', { name: /Read 2 pages/ }).getAttribute('aria-checked')).toBe('true');
    } finally {
      clock.mockRestore();
    }
  });

  it('DONE-CLOSES: ticking closes the done group; unticking inside it keeps it open', async () => {
    const user = userEvent.setup();
    open(day());
    const doneLine = await screen.findByRole('button', { name: /^1 done/ });
    await user.click(doneLine);
    expect(doneLine.getAttribute('aria-expanded')).toBe('true');
    await user.click(screen.getByRole('checkbox', { name: /Read 2 pages/ }));
    await user.click(await screen.findByRole('button', { name: 'Yes, Alhamdulillah' }));
    expect(screen.getByRole('button', { name: /^2 done/ }).getAttribute('aria-expanded')).toBe('false');
    await user.click(screen.getByRole('button', { name: /^2 done/ }));
    const ticked = screen.getAllByRole('checkbox').filter((c) => c.getAttribute('aria-checked') === 'true');
    await user.click(ticked.find((c) => !/Read 2 pages/.test(c.getAttribute('aria-label') ?? ''))!);
    await user.click(await screen.findByRole('button', { name: 'Yes, uncheck it' }));
    expect(screen.getByRole('button', { name: /^1 done/ }).getAttribute('aria-expanded')).toBe('true');
  });

  it('keeps focus inside the sheet', async () => {
    const user = userEvent.setup();
    open(day());
    await user.click(await screen.findByRole('checkbox', { name: /Read 2 pages/ }));
    await user.tab();
    expect(document.activeElement?.textContent).toBe('Not yet');
    await user.tab();
    expect(document.activeElement?.textContent).toBe('Yes, Alhamdulillah');
  });
});

// G-03 rapid taps (A-01, #27 15 Dec): on staging at 390 the confirm sheet opened as "Are you sure?" for an
// action that showed as ticked. Once the server took a tick it left the queue, and until the next day
// read came back the screen showed the server's copy from before the tick: the action flicked back.
describe('Ticks and day reads (G-03 rapid taps)', () => {
  it("G-03 rapid taps: a tick the server took doesn't flick back before the next day read", async () => {
    const user = userEvent.setup();
    const view = open(day());
    const key = myDayKey(TEST_SPACE.id, TEST_USER.id);
    let land: (d: MyDay) => void = () => {};
    vi.mocked(ticks.flushTicks).mockImplementation(async (_userId, _now, onSent) => {
      const queued = JSON.parse(window.localStorage.getItem('wmt.pending-ticks.v1') ?? '[]') as ticks.PendingTick[];
      if (!queued.length) return { sent: 0, refused: [], offline: false };
      // A day read already on its way (the minute refresh) carries the server's copy from before the tick...
      void view.queryClient
        .fetchQuery({ queryKey: key, staleTime: 0, queryFn: () => new Promise<MyDay>((resolve) => { land = resolve; }) })
        .catch(() => undefined);
      // ...then the server takes the tick, and it leaves the queue...
      for (const tick of queued) await onSent?.(tick);
      window.localStorage.removeItem('wmt.pending-ticks.v1');
      // ...and the old read lands.
      land(day());
      await new Promise((resolve) => setTimeout(resolve, 0));
      return { sent: queued.length, refused: [], offline: false };
    });
    try {
      await user.click(await screen.findByRole('checkbox', { name: /Read 2 pages/ }));
      await user.click(await screen.findByRole('button', { name: 'Yes, Alhamdulillah' }));
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
      expect(window.localStorage.getItem('wmt.pending-ticks.v1'), 'the tick was sent').toBeNull();
      expect(doneRow(/Read 2 pages/).getAttribute('aria-checked')).toBe('true');
      expect(screen.getByText('66')).toBeTruthy();
    } finally {
      vi.mocked(ticks.flushTicks).mockResolvedValue({ sent: 0, refused: [], offline: true });
    }
  });

  // Today went from "1 of 8 done" to "0 of 8 done" for up to a minute, although the tick was saved.
  describe('TWO-TABS: the app open twice, with one list of unsent ticks', () => {
    const listName = ['wmt', 'pending-ticks', 'v1'].join('.');
    const ticked = () => doneRow(/Read 2 pages/).getAttribute('aria-checked'); // TODAY-DONE: done is in the done row
    const tickHere = async () => {
      const user = userEvent.setup();
      const view = open(day());
      await user.click(await screen.findByRole('checkbox', { name: /Read 2 pages/ }));
      await user.click(await screen.findByRole('button', { name: 'Yes, Alhamdulillah' }));
      return { reads: vi.spyOn(view.queryClient, 'invalidateQueries'), list: window.localStorage.getItem(listName) };
    };
    const daysRead = (reads: { mock: { calls: unknown[][] } }) => reads.mock.calls.filter(([q]) => (q as { queryKey: string[] }).queryKey[0] === 'my-day').length;

    it('the other one sent the tick: it stays ticked here, and the day is read again', async () => {
      const { reads, list } = await tickHere();
      window.localStorage.removeItem(listName);
      await act(async () => { window.dispatchEvent(new StorageEvent('storage', { key: listName, oldValue: list, newValue: null })); });
      expect(ticked()).toBe('true');
      expect(daysRead(reads)).toBe(1);
    });

    it('this one was asleep and wasn’t told: the day is read again when it’s opened', async () => {
      const { reads } = await tickHere();
      window.localStorage.removeItem(listName);
      expect(daysRead(reads)).toBe(0);
      await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
      expect(daysRead(reads)).toBe(1);
    });

    it('a tick made in the other one shows here at once', async () => {
      open(day());
      await screen.findByRole('checkbox', { name: /Read 2 pages/ });
      const list = JSON.stringify([{ id: 'm1', userId: TEST_USER.id, taskId: 't2', day: '2027-03-10', done: true, tickedAt: '2027-03-10T12:00:00Z' }]);
      window.localStorage.setItem(listName, list);
      await act(async () => { window.dispatchEvent(new StorageEvent('storage', { key: listName, oldValue: null, newValue: list })); });
      expect(ticked()).toBe('true');
    });
  });

  // An action showed as ticked while its tick was never sent again until the next tap or reopening: past the lock, it was refused.
  it('TICK-RETRY: a tick that couldn’t be sent is tried again when the day is read, and nothing is sent once none waits', async () => {
    const user = userEvent.setup();
    const view = open(day());
    const key = myDayKey(TEST_SPACE.id, TEST_USER.id);
    let tries = 0;
    const readAgain = () => act(async () => { view.queryClient.setQueryData(key, { ...day() }, { updatedAt: Date.now() + 60_000 * (tries += 1) }); await new Promise((resolve) => setTimeout(resolve, 10)); });
    await screen.findByRole('checkbox', { name: /Read 2 pages/ });
    vi.mocked(ticks.flushTicks).mockClear();
    await readAgain();
    expect(ticks.flushTicks, 'nothing waits').not.toHaveBeenCalled();
    await user.click(screen.getByRole('checkbox', { name: /Read 2 pages/ }));
    await user.click(await screen.findByRole('button', { name: 'Yes, Alhamdulillah' }));
    vi.mocked(ticks.flushTicks).mockClear();
    await readAgain();
    expect(ticks.flushTicks, 'one waits').toHaveBeenCalledTimes(1);
    window.localStorage.clear();
    await readAgain();
    expect(ticks.flushTicks, 'sent: nothing waits').toHaveBeenCalledTimes(1);
  });

  it('TICK-LIMIT: it’s also tried again every 20 seconds, when the day can’t be read either', async () => {
    const user = userEvent.setup();
    const every = vi.spyOn(window, 'setInterval');
    open(day());
    await user.click(await screen.findByRole('checkbox', { name: /Read 2 pages/ }));
    await user.click(await screen.findByRole('button', { name: 'Yes, Alhamdulillah' }));
    const again = () => act(async () => { for (const [run, ms] of every.mock.calls) if (ms === 20_000) (run as () => void)(); await new Promise((resolve) => setTimeout(resolve, 10)); });
    vi.mocked(ticks.flushTicks).mockClear();
    await again();
    expect(ticks.flushTicks, 'one waits').toHaveBeenCalled();
    window.localStorage.clear();
    vi.mocked(ticks.flushTicks).mockClear();
    await again();
    expect(ticks.flushTicks, 'nothing waits').not.toHaveBeenCalled();
    every.mockRestore();
  });
});

describe('A missed renewal (PAY-04)', () => {
  const membershipKey = ['membership', TEST_SPACE.id, TEST_USER.id];
  const plan = { amount_kobo: 500000, currency: 'NGN', interval_months: 1, trial_days: 10 };

  it('during the grace: a Renew card, and ticking still works', async () => {
    const view = open(day());
    view.queryClient.setQueryData(membershipKey, {
      subscription: { id: 's1', status: 'past_due', trial_ends_at: null, current_period_end: '2027-03-10T10:00:00Z', next_charge_at: '2027-03-11T10:00:00Z', grace_ends_at: '2027-03-15T22:00:00Z' },
      plan, card: null, payments: [],
    });
    // PAY-BETA-3: no saved card (moved from the old app, or pays by transfer): nothing was charged, so it's due.
    expect(await screen.findByText('Your membership is due. Pay ₦5,000 by 11pm on Monday 15 March to keep ticking.')).toBeTruthy();
    expect(screen.queryByText(/didn't go through/)).toBeNull();
    expect(screen.getByRole('link', { name: 'Renew' }).getAttribute('href')).toBe('/you/membership');
    expect(screen.getByRole('checkbox', { name: /Read 2 pages/ }).hasAttribute('aria-disabled')).toBe(false);
  });

  it('REFUND-TOLD: after a full refund, says that, even with the card still saved', async () => {
    const view = open(day());
    view.queryClient.setQueryData(membershipKey, {
      subscription: { id: 's1', status: 'past_due', trial_ends_at: null, current_period_end: '2027-03-10T10:00:00Z', next_charge_at: '2027-03-11T10:00:00Z', grace_ends_at: '2027-03-15T22:00:00Z', refunded_kobo: 500000 },
      plan, card: { card_brand: 'visa', last4: '4081', channel: 'card' }, payments: [],
    });
    expect(await screen.findByText('Your ₦5,000 was refunded. To keep ticking, pay by 11pm on Monday 15 March.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Pay' }).getAttribute('href')).toBe('/you/membership');
    expect(screen.queryByText(/didn't go through|is due/)).toBeNull();
  });

  it('during the grace, with a saved card that was refused: the payment didn\'t go through', async () => {
    const view = open(day());
    view.queryClient.setQueryData(membershipKey, {
      subscription: { id: 's1', status: 'past_due', trial_ends_at: null, current_period_end: '2027-03-10T10:00:00Z', next_charge_at: '2027-03-11T10:00:00Z', grace_ends_at: '2027-03-15T22:00:00Z' },
      plan, card: { card_brand: 'visa', last4: '4081', channel: 'card' }, payments: [],
    });
    expect(await screen.findByText('This month’s ₦5,000 didn’t go through. Renew by 11pm on Monday 15 March to keep ticking.')).toBeTruthy();
  });

  it('after the grace: ticking is paused until the membership is renewed, and the card can\'t be put off', async () => {
    const view = open(day());
    view.queryClient.setQueryData(membershipKey, {
      subscription: { id: 's1', status: 'blocked', trial_ends_at: null, current_period_end: '2027-03-01T10:00:00Z', next_charge_at: null, grace_ends_at: '2027-03-06T10:00:00Z' },
      plan, card: null, payments: [],
    });
    expect(await screen.findByText('Ticking is paused until the ₦5,000 fee is paid.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Later' })).toBeNull();
    expect(screen.getByRole('checkbox', { name: /Read 2 pages/ }).getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByText(/paused until your membership is renewed/, { selector: 'span' })).toBeTruthy();
    // UI audit finding 5: one line above the list says why, with the way back.
    // UI audit findings 1 and 5: the way back is one alert right above the list, the only ink button.
    const alert = screen.getByRole('region', { name: 'Ticking is paused' });
    expect(within(alert).getByRole('link', { name: 'Renew' }).getAttribute('href')).toBe('/you/membership');
  });
});

describe('The free trial (PAY-07, DEC-20)', () => {
  const membershipKey = ['membership', TEST_SPACE.id, TEST_USER.id];
  const plan = { amount_kobo: 500000, currency: 'NGN', interval_months: 1, trial_days: 10 };
  const trial = (ends: string) => ({ id: 's1', status: 'trialing', trial_ends_at: ends, current_period_end: null, next_charge_at: null, grace_ends_at: null });

  it('from day 8, asked to pay, with the end date and the fee', async () => {
    const view = open(day());
    view.queryClient.setQueryData(membershipKey, { subscription: trial('2027-03-12T22:00:00Z'), plan, card: null, payments: [] });
    expect(await screen.findByText('Your 10 days end Fri 12 Mar. If WMT is working for you, stay with us: ₦5,000 a month keeps the platform and community running. Pay now, and your month starts when your 10 days end.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Pay' }).getAttribute('href')).toBe('/you/membership');
    expect(screen.getByRole('button', { name: 'Later' })).toBeTruthy();
  });

  it('earlier in the trial, nothing to pay yet', async () => {
    const view = open(day());
    view.queryClient.setQueryData(membershipKey, { subscription: trial('2027-03-16T22:00:00Z'), plan, card: null, payments: [] });
    expect(await screen.findByRole('checkbox', { name: /Read 2 pages/ })).toBeTruthy();
    expect(screen.queryByText(/Your free days end/)).toBeNull();
  });

  it('MT-05: a Space that was free gets a price: told from the start of the notice, not only its last days', async () => {
    const view = open(day());
    view.queryClient.setQueryData(membershipKey, { subscription: { ...trial('2027-03-30T22:00:00Z'), under_notice: true }, plan, card: null, payments: [] });
    expect(await screen.findByText(`${TEST_SPACE.name} is free for you until Tue 30 Mar. After that it’s ₦5,000 a month. Pay or leave: you’re never charged unless you pay.`)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Choose' }).getAttribute('href')).toBe('/you/membership');
  });

  it('a trial that ended unpaid: pay within the grace', async () => {
    const view = open(day());
    view.queryClient.setQueryData(membershipKey, {
      subscription: { id: 's1', status: 'past_due', trial_ends_at: '2027-03-09T22:00:00Z', current_period_end: null, next_charge_at: null, grace_ends_at: '2027-03-14T22:00:00Z' },
      plan, card: null, payments: [],
    });
    expect(await screen.findByText('Your 10 days have ended. To stay with us, pay ₦5,000 by 11pm on Sunday 14 March and keep ticking.')).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: /Read 2 pages/ }).hasAttribute('aria-disabled')).toBe(false);
  });
});

describe('Belts (G-04)', () => {
  it('celebrates a new belt once, and shows the reached belt even if XP dips', async () => {
    const user = userEvent.setup();
    const view = open(day({ stats: { coins: 0, xp: 3900, streak: 0, best_streak: 0 } }));
    view.queryClient.setQueryData(['my-belt', TEST_SPACE.id, TEST_USER.id], { belt: 'green', unseen: { belt: 'green', reached_at: '2027-03-10T12:00:00Z' } });
    const sheet = await screen.findByRole('dialog', { name: 'Green belt' });
    expect(sheet.textContent).toContain("Alhamdulillah, you've reached the Green belt. Next: Blue at 9,000 XP.");
    expect(screen.getByText('Green')).toBeTruthy(); // 3,900 XP after a correction, but Green is kept
    await user.click(screen.getByRole('button', { name: 'Alhamdulillah' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a member moved from the old app shows the belt held at the switch, not the one their XP says (Dec-45)', async () => {
    const view = open(day({ stats: { coins: 0, xp: 6000, streak: 0, best_streak: 0 } }));
    view.queryClient.setQueryData(['my-belt', TEST_SPACE.id, TEST_USER.id], { belt: 'yellow', unseen: null });
    expect(await screen.findByText('Yellow')).toBeTruthy();
    expect(screen.queryByText('Green')).toBeNull();
  });
});

describe('Month review card (G-13)', () => {
  it('on the 1st, the recap of the month just ended', async () => {
    const view = open(day({ day: '2027-04-01', now: '2027-04-01T08:00:00Z', lock_at: '2027-04-01T22:00:00Z' }, '2027-04-01T08:00:00Z'));
    view.queryClient.setQueryData(['month-recap', TEST_SPACE.id, TEST_USER.id, '2027-03-01'], {
      month: '2027-03-01', ready: true, days_on_track: 22, days_counted: 28, perfect_days: 4, goals: [], review: null,
    });
    expect(await screen.findByText('Your March recap is ready. Review the month in 2 minutes.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Review March' }).getAttribute('href')).toBe('/goals/review/2027-03-01');
  });

  // FIRST-MONTH (Reviewer, #830 24 Dec): not for the month someone joined after the 25th of. Its targets were for all of it.
  for (const [firstDay, shown] of [['2027-03-26', false], ['2027-03-27', false], ['2027-03-28', false], ['2027-03-31', false], ['2027-03-25', true], ['2027-01-10', true]] as const) {
    it(`first counted day ${firstDay}: ${shown ? 'the card' : 'no card'} for March`, async () => {
      const view = open(day({ day: '2027-04-01', now: '2027-04-01T08:00:00Z', lock_at: '2027-04-01T22:00:00Z' }, '2027-04-01T08:00:00Z'));
      view.queryClient.setQueryData(['my-first-day', TEST_SPACE.id, TEST_USER.id], firstDay);
      view.queryClient.setQueryData(['month-recap', TEST_SPACE.id, TEST_USER.id, '2027-03-01'], {
        month: '2027-03-01', ready: true, days_on_track: 5, days_counted: 5, perfect_days: 5, goals: [], review: null,
      });
      await screen.findByText((_, el) => el?.tagName === 'P' && (el.textContent ?? '').startsWith('Thursday 1 April'));
      if (shown) expect(await screen.findByRole('link', { name: 'Review March' })).toBeTruthy();
      else {
        await act(async () => { await new Promise((done) => { setTimeout(done, 50); }); });
        expect(screen.queryByRole('link', { name: 'Review March' })).toBeNull();
      }
    });
  }
});

describe('B-01: what’s due couldn’t be read', () => {
  it('says so, with Try again, so a deadline never passes unseen', async () => {
    const view = open(day());
    await screen.findByText((_, el) => el?.tagName === 'P' && (el.textContent ?? '').startsWith('Wednesday 10 March'));
    expect(screen.queryByText(/We couldn't load/)).toBeNull();
    await act(async () => {
      await view.queryClient.fetchQuery({ queryKey: missItemsKey(TEST_SPACE.id, TEST_USER.id), queryFn: () => Promise.reject(new Error('down')), retry: false }).catch(() => undefined);
    });
    expect(await screen.findByText("We couldn't load your missed days.")).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});

describe('Share cards on Today (G-11)', () => {
  it('offers to share a perfect day and a streak milestone', async () => {
    const all = day({ stats: { coins: 0, xp: 0, streak: 30, best_streak: 30 } });
    open({ ...all, tasks: all.tasks.map((t) => ({ ...t, done: true })) });
    expect(await screen.findByText('Perfect day, alhamdulillah. Share it?')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Share' })).toBeTruthy();
  });

  it('MISS-REASON: with everything ticked but the day missed, no perfect day is offered', async () => {
    const all = day({ result: { status: 'missed', pct: 100, reason: 'overdue' } }, '2027-03-10T22:05:00Z');
    open({ ...all, tasks: all.tasks.map((t) => ({ ...t, done: true })) });
    expect(await screen.findByText(/overdue: a missed day\.$/)).toBeTruthy();
    expect(screen.queryByText('Perfect day, alhamdulillah. Share it?')).toBeNull();
  });
});

describe('QA-1e: "Your week is ready" waits for a full week', () => {
  const story = { week_start: '2027-03-01', week_end: '2027-03-07', days_on_track: 2, average: 70, best_day: null, prayers_done: 10, prayers_total: 15, family_average: null, has_family: true, best_moment: null };
  function withWeek(firstDay: string | null) {
    const view = open(day());
    view.queryClient.setQueryData(['weekly-story', TEST_SPACE.id, TEST_USER.id], story);
    view.queryClient.setQueryData(['my-first-day', TEST_SPACE.id, TEST_USER.id], firstDay);
    return view;
  }

  it('a brand-new member, with no closed day yet, doesn’t see it', async () => {
    withWeek(null);
    await screen.findByRole('button', { name: /^\d+ done · Pray Fajr on time/ });
    expect(screen.queryByRole('link', { name: /Your week is ready/ })).toBeNull();
  });

  it('a member who joined mid-week doesn’t see that week', async () => {
    withWeek('2027-03-04');
    await screen.findByRole('button', { name: /^\d+ done · Pray Fajr on time/ });
    expect(screen.queryByRole('link', { name: /Your week is ready/ })).toBeNull();
  });

  it('after a full week (or with history moved from the old app), it’s there', async () => {
    withWeek('2027-03-01');
    expect((await screen.findByRole('link', { name: /Your week is ready/ })).getAttribute('href')).toBe('/today/week');
  });

  it.each([[null, 'Nothing was tracked'], [0, null], [70, '70% average']] as const)('P-04: with an average of %s it says %s, never "0% average"', async (average, line) => {
    const view = open(day());
    view.queryClient.setQueryData(['weekly-story', TEST_SPACE.id, TEST_USER.id], { ...story, average });
    view.queryClient.setQueryData(['my-first-day', TEST_SPACE.id, TEST_USER.id], '2027-03-01');
    const link = await screen.findByRole('link', { name: /Your week is ready/ });
    expect(link.textContent).toBe(`Your week is ready${line ?? ''}`);
  });
});

describe('SYNC-LATER part B: ticks from an earlier day', () => {
  it('says what still waits, by day, with Try again; once they reach us, says so, and that the day counts now', async () => {
    const user = userEvent.setup();
    const t = (id: string, taskId: string) => ({ id, userId: TEST_USER.id, taskId, day: '2027-03-08', done: true, tickedAt: '2027-03-08T19:00:00.000Z', spaceId: TEST_SPACE.id });
    window.localStorage.setItem('wmt.pending-ticks.v1', JSON.stringify([t('00000000-0000-4000-8000-000000000001', 'x1'), t('00000000-0000-4000-8000-000000000002', 'x2')]));
    vi.mocked(ticks.flushTicks).mockResolvedValue({ sent: 0, refused: [], offline: true });
    open(day());
    const line = await screen.findByText('2 ticks from Monday haven’t reached us yet.');
    // TICK-STILL: under the actions, since it comes and goes during a visit and must move none of them.
    const lastAction = screen.getAllByRole('checkbox').at(-1)!;
    expect(lastAction.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    vi.mocked(ticks.flushTicks).mockImplementation(async () => {
      window.localStorage.removeItem('wmt.pending-ticks.v1');
      return { sent: 2, refused: [], offline: false, days: [{ day: '2027-03-08', sent: 2, status: 'met' }] };
    });
    try {
      await user.click(within(line.parentElement!).getByRole('button', { name: 'Try again' }));
      const landed = await screen.findByText('Monday’s 2 ticks reached us. The day counts now.');
      expect(screen.getAllByRole('checkbox').at(-1)!.compareDocumentPosition(landed) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(screen.queryByText(/haven’t reached us yet/)).toBeNull();
    } finally {
      vi.mocked(ticks.flushTicks).mockResolvedValue({ sent: 0, refused: [], offline: true });
    }
  });
});
