import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as grace from '../../lib/grace';
import { missItemsKey, type MissItem } from '../../lib/missed';
import * as slept from '../../lib/sleptOff';
import { myDayKey, type MyDay } from '../../lib/today';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

vi.mock('../../lib/sleptOff', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/sleptOff')>();
  return {
    ...real,
    spendSleptOff: vi.fn().mockResolvedValue({ day: '2027-03-08', used_at: '2027-03-10T09:00:00Z', open_until: '2027-03-10T22:00:00Z' }),
    tickReopenedDay: vi.fn().mockResolvedValue({ done: 3, total: 5, pct: 60 }),
  };
});
afterEach(() => vi.clearAllMocks());

const AVAILABLE: slept.SleptOffState = { enabled: true, month: '2027-03-01', available: true, used: null };
const GRACE: grace.Grace = {
  leave: { this_month: 1, next_month: 1 },
  bookedLeave: [],
  pause: null,
  support: null,
  recent: [{ day: '2027-03-08', status: 'missed' }, { day: '2027-03-05', status: 'leave' }],
  pardonable: [],
  toReview: [],
};
const REOPENED: slept.SleptOffDay = {
  day: '2027-03-08', open_until: '2027-03-10T22:00:00Z', open: true, status: 'missed', pct: 40, standard_pct: 80,
  tasks: [
    { id: 't1', title: 'Pray Fajr on time', must: true, builtin: null, done: true },
    { id: 't2', title: 'Morning adhkar', must: false, builtin: null, done: false },
  ],
};

function openGrace(state: slept.SleptOffState) {
  const view = renderApp('/you/grace');
  view.queryClient.setQueryData(grace.graceKey(TEST_SPACE.id), GRACE);
  view.queryClient.setQueryData(slept.sleptOffKey(TEST_SPACE.id), state);
  view.queryClient.setQueryData(slept.sleptOffDayKey(TEST_SPACE.id, '2027-03-08'), REOPENED);
  return view;
}

describe('D-21 I slept off', () => {
  it('D-21: asks the honesty question before spending the voucher, and Cancel changes nothing', async () => {
    const user = userEvent.setup();
    openGrace(AVAILABLE);
    await user.click(await screen.findByRole('button', { name: 'I slept off' }));
    const sheet = await screen.findByRole('dialog', { name: 'Did you genuinely sleep off?' });
    expect(within(sheet).getByText('Allaah is witness to what you say.')).toBeTruthy();
    expect(within(sheet).getByText(/It reopens Mon 8 Mar/)).toBeTruthy();
    await user.click(within(sheet).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(slept.spendSleptOff).not.toHaveBeenCalled();
  });

  // #830 (24 Dec): Enter pressed twice spent the month's only one, with the question unread.
  it('Enter pressed twice only asks', async () => {
    const user = userEvent.setup();
    openGrace(AVAILABLE);
    (await screen.findByRole('button', { name: 'I slept off' })).focus();
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('dialog', { name: 'Did you genuinely sleep off?' })).toBeTruthy();
    expect(document.activeElement?.textContent).toBe('Did you genuinely sleep off?');
    await user.keyboard('{Enter}');
    expect(slept.spendSleptOff).not.toHaveBeenCalled();
  });

  it('D-21: "Yes, I genuinely slept off" spends it on that day and opens the day to tick', async () => {
    const user = userEvent.setup();
    openGrace(AVAILABLE);
    await user.click(await screen.findByRole('button', { name: 'I slept off' }));
    await user.click(await screen.findByRole('button', { name: 'Yes, I genuinely slept off' }));
    await waitFor(() => expect(slept.spendSleptOff).toHaveBeenCalledWith(TEST_SPACE.id, '2027-03-08'));
    expect(await screen.findByRole('heading', { name: 'I slept off' })).toBeTruthy();
    expect(screen.getByText(/1 of 2 done · 40%/)).toBeTruthy();
  });

  it('D-21: only missed days offer it, and only while this month\'s voucher is there', async () => {
    openGrace({ ...AVAILABLE, available: false, used: { day: '2027-03-01', used_at: '2027-03-02T09:00:00Z', open_until: '2027-03-02T22:00:00Z', open: false } });
    expect(await screen.findByText('Mon 8 Mar')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'I slept off' })).toBeNull();
  });

  it('is not offered on a day the database would refuse: ticking was paused, or its pardon is being decided', async () => {
    openGrace({ ...AVAILABLE, refused: ['2027-03-08'] });
    expect(await screen.findByText('Mon 8 Mar')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'I slept off' })).toBeNull();
    expect(slept.canSleptOff({ ...AVAILABLE, refused: ['2027-03-08'] }, '2027-03-07')).toBe(true);
  });

  it('D-21: a Space with it off shows nothing about it', async () => {
    openGrace({ ...AVAILABLE, enabled: false });
    expect(await screen.findByText('Mon 8 Mar')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'I slept off' })).toBeNull();
    expect(screen.queryByRole('button', { name: /I slept off.*Once a month/ })).toBeNull();
  });

  it('D-21: the day it reopened says so in history, with a way back to tick it while it is open', async () => {
    openGrace({ ...AVAILABLE, available: false, used: { day: '2027-03-08', used_at: '2027-03-10T09:00:00Z', open_until: '2027-03-10T22:00:00Z', open: true } });
    expect(await screen.findByText('I SLEPT OFF')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Tick this day' }).getAttribute('href')).toBe('/today/slept-off/2027-03-08');
  });

  it('D-21: a tick on the reopened day goes through the confirm sheet', async () => {
    const user = userEvent.setup();
    const view = renderApp('/today/slept-off/2027-03-08');
    view.queryClient.setQueryData(slept.sleptOffDayKey(TEST_SPACE.id, '2027-03-08'), REOPENED);
    await user.click(await screen.findByRole('checkbox', { name: /Morning adhkar/ }));
    await user.click(await screen.findByRole('button', { name: 'Yes, Alhamdulillah' }));
    await waitFor(() => expect(slept.tickReopenedDay).toHaveBeenCalledWith('t2', '2027-03-08', true));
  });

  it('D-21: once the day has closed again, taps do nothing', async () => {
    const user = userEvent.setup();
    const view = renderApp('/today/slept-off/2027-03-08');
    view.queryClient.setQueryData(slept.sleptOffDayKey(TEST_SPACE.id, '2027-03-08'), { ...REOPENED, open: false });
    await user.click(await screen.findByRole('checkbox', { name: /Morning adhkar/ }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText(/This day has closed again/)).toBeTruthy();
    expect(slept.tickReopenedDay).not.toHaveBeenCalled();
  });

  it('M-28: a day that isn’t open says which day, why, and where to go instead', async () => {
    const view = renderApp('/today/slept-off/2027-03-08');
    view.queryClient.setQueryData(slept.sleptOffDayKey(TEST_SPACE.id, '2027-03-08'), null);
    expect(await screen.findByRole('heading', { level: 2, name: 'Mon 8 Mar isn’t open to tick' })).toBeTruthy();
    expect(screen.getByText(/stays open until the day closes that night, and for at least an hour\./)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Back to Today' }).getAttribute('href')).toBe('/today');
    expect(screen.getByRole('link', { name: 'Leave and grace' }).getAttribute('href')).toBe('/you/grace');
  });

  it('D-21: the missed-day card on Today offers it for my own missed day', async () => {
    const view = renderApp('/today');
    const data: MyDay = {
      day: '2027-03-10', now: '2027-03-10T12:00:00Z', lock_at: '2027-03-10T22:00:00Z', time_zone: 'Africa/Lagos', standard_pct: 80,
      tasks: [{ id: 't1', title: 'Walk', anchor: 'evening', at_time: null, must: false, goal_id: 'g1', pillar: 'health', done: false }],
      result: null, yesterday: null, stats: { coins: 0, xp: 0, streak: 0, best_streak: 0 }, week: { on_track: 0, closed: 0 },
      family: null, has_goals: true, plan_month: null,
    };
    const overdue: MissItem = {
      id: 'i1', space_id: TEST_SPACE.id, owner_id: TEST_USER.id, member_id: TEST_USER.id, day: '2027-03-09', kind: 'reflection_note',
      due_at: '2027-03-10T08:00:00Z', min_seconds: 300, amount_kobo: null, status: 'open', note: null, submitted_at: null,
      member: { first_name: 'Amina', gender: 'sister' },
    };
    view.queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), data);
    view.queryClient.setQueryData(missItemsKey(TEST_SPACE.id, TEST_USER.id), [overdue]);
    view.queryClient.setQueryData(slept.sleptOffKey(TEST_SPACE.id), AVAILABLE);
    expect(await screen.findByText('Your voice note for Tue 9 Mar is overdue. Record it to tick again.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'I slept off' })).toBeTruthy();
  });

  it('D-21: a buddy note I owe for someone else\'s day does not offer it', async () => {
    const view = renderApp('/today');
    const data: MyDay = {
      day: '2027-03-10', now: '2027-03-10T12:00:00Z', lock_at: '2027-03-10T22:00:00Z', time_zone: 'Africa/Lagos', standard_pct: 80,
      tasks: [], result: null, yesterday: null, stats: { coins: 0, xp: 0, streak: 0, best_streak: 0 }, week: { on_track: 0, closed: 0 },
      family: null, has_goals: true, plan_month: null,
    };
    const buddyNote: MissItem = {
      id: 'i2', space_id: TEST_SPACE.id, owner_id: TEST_USER.id, member_id: 'u2', day: '2027-03-09', kind: 'buddy_note',
      due_at: '2027-03-11T08:00:00Z', min_seconds: 120, amount_kobo: null, status: 'open', note: null, submitted_at: null,
      member: { first_name: 'Halimah', gender: 'sister' },
    };
    view.queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), data);
    view.queryClient.setQueryData(missItemsKey(TEST_SPACE.id, TEST_USER.id), [buddyNote]);
    view.queryClient.setQueryData(slept.sleptOffKey(TEST_SPACE.id), AVAILABLE);
    expect(await screen.findByText(/Halimah missed yesterday/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'I slept off' })).toBeNull();
  });

  it('D-21: says what each refusal means', () => {
    expect(slept.sleptOffMessage(new Error('slept_off_used'))).toBe("You've already used your I slept off this month.");
    expect(slept.sleptOffMessage(new Error('pardon_open'))).toBe('A pardon for that day is being decided. Wait for the panel first.');
    expect(slept.sleptOffMessage(new Error('day_locked'))).toBe('The day closed again at 11pm, so that tick didn’t count.');
    expect(slept.sleptOffMessage(new Error('boom'))).toBe('Something went wrong on our side. Please try again.');
    expect(slept.canSleptOff(AVAILABLE, '2027-03-08', 'missed')).toBe(true);
    expect(slept.canSleptOff(AVAILABLE, '2027-03-08', 'leave')).toBe(false);
    expect(slept.canSleptOff({ ...AVAILABLE, available: false }, '2027-03-08', 'missed')).toBe(false);
  });
});
