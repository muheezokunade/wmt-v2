import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as grace from '../../lib/grace';
import { isoDate } from '../../lib/goals';
import { missItemsKey, type MissItem } from '../../lib/missed';
import { spaceRulesKey, type SpaceRules } from '../../lib/onboarding';
import { addDays, dayOptions, feeMoveLine, feePausedLine, pauseDates } from '../../lib/pauseRequests';
import { myDayKey, type MyDay } from '../../lib/today';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

vi.mock('../../lib/grace', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/grace')>();
  return {
    ...real,
    bookLeave: vi.fn().mockResolvedValue(1),
    requestPardon: vi.fn().mockResolvedValue('p1'),
    votePardon: vi.fn().mockResolvedValue('open'),
    startComeback: vi.fn().mockResolvedValue('2027-03-12'),
  };
});
afterEach(() => vi.clearAllMocks());

const GRACE: grace.Grace = {
  leave: { this_month: 2, next_month: 1 },
  bookedLeave: [],
  pause: null,
  support: null,
  recent: [{ day: '2027-03-08', status: 'missed' }],
  pardonable: [{ member_id: 'u2', first_name: 'Halimah', day: '2027-03-09' }],
  toReview: [{ id: 'r1', member_name: 'Yusuf', buddy_name: 'Ibrahim', day: '2027-03-08', yes: 1, no: 0, panel: 5, my_vote: null }],
};

const RULES: SpaceRules = {
  standard: 80, lockTime: '23:00:00', mustFails: true, reflectionMinutes: 5, notesDue: '09:00:00', buddyMinutes: 2,
  pledgeKobo: 500_000, pledgeHours: 72, leave: 1, pardon: true, prayersMust: true,
};

function open(path: string, changed: Partial<grace.Grace> = {}, rules = RULES) {
  const view = renderApp(path);
  view.queryClient.setQueryData(grace.graceKey(TEST_SPACE.id), { ...GRACE, ...changed });
  view.queryClient.setQueryData(spaceRulesKey(TEST_SPACE.id), rules);
  return view;
}

describe('Leave and grace (D-06)', () => {
  it('shows leave left, books a leave day, stands in for the buddy, and votes', async () => {
    const user = userEvent.setup();
    open('/you/grace');
    expect(await screen.findByText('leave days left', { exact: false })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Take a leave day' }));
    const tomorrow = addDays(isoDate(new Date()), 1);
    await user.selectOptions(screen.getByLabelText('Leave day'), tomorrow);
    await user.click(screen.getByRole('button', { name: 'Book' }));
    await waitFor(() => expect(grace.bookLeave).toHaveBeenCalledWith(TEST_SPACE.id, tomorrow));

    expect(screen.getByText(/Your buddy Halimah missed Tue 9 Mar/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Stand in for 10 coins' }));
    await waitFor(() => expect(grace.requestPardon).toHaveBeenCalledWith(TEST_SPACE.id, 'u2', '2027-03-09'));

    expect(screen.getByText('It costs 10 coins. If the panel says yes, you get 15 back. If it says no, you don\'t get the 10 back. If it doesn\'t decide within 7 days, you do.')).toBeTruthy();
    expect(screen.getByText('Yusuf missed Mon 8 Mar. Ibrahim is standing in for them. Should the miss be pardoned?')).toBeTruthy();
    expect(screen.getByText(/^1 yes and 0 no so far\./)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Yes, pardon it' }));
    await waitFor(() => expect(grace.votePardon).toHaveBeenCalledWith('r1', true));
  });

  it('M-56: after voting, the answer shows, and can be changed', async () => {
    const user = userEvent.setup();
    open('/you/grace', { toReview: [{ ...GRACE.toReview[0]!, my_vote: true }] });
    expect(await screen.findByText('You said yes.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Yes, pardon it' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Change my answer' }));
    await user.click(screen.getByRole('button', { name: 'No' }));
    await waitFor(() => expect(grace.votePardon).toHaveBeenCalledWith('r1', false));
  });

  it('M-57: a booked pause leads, and no leave day inside it is offered', async () => {
    const user = userEvent.setup();
    const today = isoDate(new Date());
    const pause = { start_day: addDays(today, 2), end_day: addDays(today, 4) };
    open('/you/grace', { pause });
    expect(await screen.findByText('PAUSE BOOKED')).toBeTruthy();
    expect(screen.getByText(new RegExp(`You're back on ${pauseDates(addDays(today, 5), addDays(today, 5))}\\.`))).toBeTruthy();
    expect(screen.getByRole('link', { name: 'See or cancel it' }).getAttribute('href')).toBe('/you/grace/pause');
    await user.click(screen.getByRole('button', { name: 'Take a leave day' }));
    const days = within(screen.getByLabelText('Leave day')).getAllByRole('option').map((o) => (o as HTMLOptionElement).value);
    expect(days).toContain(addDays(today, 1));
    expect(days.filter((d) => d >= pause.start_day && d <= pause.end_day)).toEqual([]);
  });

  it('M-57: a pause that has started says so', async () => {
    const today = isoDate(new Date());
    open('/you/grace', { pause: { start_day: today, end_day: addDays(today, 4) } });
    expect(await screen.findByText('PAUSED NOW')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'See your pause' })).toBeTruthy();
  });

  it('M-50: Pay with coins shows only while something is owed', async () => {
    const view = open('/you/grace');
    view.queryClient.setQueryData(missItemsKey(TEST_SPACE.id, TEST_USER.id), []);
    await screen.findByText('leave days left', { exact: false });
    expect(screen.queryByRole('link', { name: 'Pay with coins' })).toBeNull();
    view.queryClient.setQueryData(missItemsKey(TEST_SPACE.id, TEST_USER.id), [
      { id: 'i1', kind: 'donation', status: 'open', owner_id: TEST_USER.id, member_id: TEST_USER.id, day: '2027-03-08' } as MissItem]);
    expect((await screen.findByRole('link', { name: 'Pay with coins' })).getAttribute('href')).toBe('/today/item/i1');
  });

  it('M-50: a missed day says what this group asks for, not what WMT once did', async () => {
    const user = userEvent.setup();
    open('/you/grace', {}, { ...RULES, notesDue: '10:30:00', pledgeKobo: 200_000, buddyMinutes: 0 });
    await user.click(await screen.findByRole('button', { name: /^After a missed day ?Send a voice note by 10:30am the next morning, and give ₦2,000 to charity within 72 hours\./ }));
    const sheet = within(screen.getByRole('dialog'));
    expect(sheet.getByText('Your own voice note, at least 5 minutes, by 10:30am the next morning.')).toBeTruthy();
    expect(sheet.queryByText(/Your buddy sends/)).toBeNull();
  });

  it('N-105: a booked leave day is its own row, with a full-size button', async () => {
    open('/you/grace', { bookedLeave: [{ day: '2027-03-19' }] });
    expect(await screen.findByText("Leave booked. Already taken off March's days.")).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel leave on Fri 19 Mar' })).toBeTruthy();
  });

  // The database only cancels a day that hasn't started, and a day WMT gave isn't taken off anyone's month.
  it('leave that has started says what it does, and offers no Cancel', async () => {
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    open('/you/grace', { bookedLeave: [{ day: today }] });
    expect(await screen.findByText('A leave day. Nothing counts today; your streak is safe.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Cancel leave/ })).toBeNull();
    expect(screen.queryByText(/Already taken off/)).toBeNull();
  });

  it('with no leave left there is nothing to book, and it says so', async () => {
    open('/you/grace', { leave: { this_month: 0, next_month: 0 } });
    expect(await screen.findByText('You have no leave days left to book for this month or next.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Take a leave day' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('M-20: what a pause does to the fee, and which days are offered', () => {
    const sub = (status: string) => ({ status, next_charge_at: '2027-01-10T08:00:00Z', trial_ends_at: '2027-01-05T08:00:00Z' }) as Parameters<typeof feePausedLine>[0];
    // PAUSE-FEE: a pause made up to 11:59pm on 31 December in Lagos moves the fee date; from midnight it doesn't.
    expect(feePausedLine(sub('active'), 7, { made: '2026-12-31T22:59:59Z' })).toBe('Your next fee would move from Sun 10 Jan to Sun 17 Jan.');
    expect(feePausedLine(sub('active'), 7, { made: '2026-12-31T23:00:00Z' })).toBe('');
    expect(feeMoveLine(sub('active'), 7, { made: '2026-12-31T22:59:59Z' })).toBe(' Your next fee moves back from Sun 10 Jan to Sun 3 Jan.');
    expect(feeMoveLine(sub('active'), 7, { made: '2026-12-31T23:00:00Z' })).toBe('');
    expect(feePausedLine(sub('trialing'), 7, { made: '2027-02-01T09:00:00Z' })).toBe('Your free days would end on Tue 12 Jan instead of Tue 5 Jan.');
    expect(feePausedLine(sub('trialing'), 7)).toBe('Your free days would end on Tue 12 Jan instead of Tue 5 Jan.');
    // NEWCOMERS: before their 10 days start (1 January), only a pause's days from then on move their end.
    const waits = { status: 'trialing', trial_ends_at: '2027-01-10T22:00:00Z', free_from: '2099-01-01' } as Parameters<typeof feePausedLine>[0];
    expect(feePausedLine(waits, 2, { start: '2098-12-29', end: '2098-12-30', trialDays: 10 })).toBe('Your 10 days still start on Thursday 1 January.');
    expect(feePausedLine(waits, 3, { start: '2098-12-31', end: '2099-01-02', trialDays: 10 })).toBe('Your 10 days start on Thursday 1 January and would end on Tue 12 Jan instead of Sun 10 Jan.');
    expect(feeMoveLine(waits, 3, { start: '2098-12-31', end: '2099-01-02', trialDays: 10 })).toBe(' Your 10 days start on Thursday 1 January and end on Fri 8 Jan instead of Sun 10 Jan.');
    expect(feePausedLine(sub('past_due'), 7)).toBe('');
    expect(feePausedLine(null, 7)).toBe('');
    expect(dayOptions('2026-12-30', '2027-01-02', (d) => d === '2026-12-31')).toEqual(['2026-12-30', '2027-01-01', '2027-01-02']);
  });

  it('opens the note a buddy sent for a missed day', async () => {
    const view = renderApp('/you/grace');
    view.queryClient.setQueryData(grace.graceKey(TEST_SPACE.id), { ...GRACE, buddyNotes: [{ id: 'i9', day: '2027-03-08' }] });
    expect((await screen.findByRole('link', { name: "Hear your buddy's note" })).getAttribute('href')).toBe('/today/item/i9?from=grace');
  });

  it('words what the database refuses', () => {
    expect(grace.graceMessage(new Error('own_pardon'))).toBe('Only your buddy can ask for a pardon for you.');
    expect(grace.graceMessage(new Error('no_leave_left'))).toBe('No leave days left for that month.');
  });

  it('comeback mode: up to 3 focus actions, in the order of the day, with a count (N-90)', async () => {
    const user = userEvent.setup();
    const view = renderApp('/you/grace/comeback');
    const now = new Date();
    view.queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), {
      day: now.toISOString().slice(0, 10), now: now.toISOString(), lock_at: new Date(now.getTime() + 3_600_000).toISOString(),
      time_zone: 'Africa/Lagos', standard_pct: 80,
      tasks: ['A', 'B', 'C', 'D'].map((x) => ({ id: x, title: `Action ${x}`, anchor: x === 'D' ? 'after_fajr' : 'any_time', at_time: null, must: false, goal_id: 'g', pillar: 'faith', done: false })),
      result: null, yesterday: null, stats: { coins: 0, xp: 0, streak: 0, best_streak: 0 }, week: { on_track: 0, closed: 0 }, family: null,
      has_goals: true, plan_month: null,
    } satisfies MyDay);
    expect(await screen.findByText('Pick 1 to 3 things to start.')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^Action/ }).map((b) => b.textContent)).toEqual(['Action D', 'Action A', 'Action B', 'Action C']);
    for (const x of ['A', 'B', 'C']) await user.click(await screen.findByRole('button', { name: `Action ${x}` }));
    expect(screen.getByText('3 of 3 picked')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Action D' }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Start comeback mode' }));
    await waitFor(() => expect(grace.startComeback).toHaveBeenCalledWith(TEST_SPACE.id, ['A', 'B', 'C']));
  });
});
