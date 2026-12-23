import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setActionTime } from '../../lib/actionTime';
import { myDayKey, type MyDay } from '../../lib/today';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

// PLACE-ACTIONS (Reviewer, 19 Dec): moved members' actions arrive as "Any time".
vi.mock('../../lib/actionTime', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/actionTime')>();
  return { ...real, setActionTime: vi.fn().mockResolvedValue(undefined) };
});
vi.mock('../../lib/ticks', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/ticks')>();
  return { ...real, flushTicks: vi.fn().mockResolvedValue({ sent: 0, refused: [], offline: true }) };
});

beforeEach(() => window.localStorage.clear());
afterEach(() => vi.clearAllMocks());

const MOVED = ['Do Istighfar', 'Do Skincare', 'Follow my Diet', 'Gym workout', 'Read a book', 'Drink water', 'Journal', 'Call family'];
function day(titles: string[]): MyDay {
  return {
    day: '2027-03-10', now: '2027-03-10T12:00:00Z', lock_at: '2027-03-10T22:00:00Z', time_zone: 'Africa/Lagos', standard_pct: 80,
    tasks: [
      { id: 'p1', title: 'Fajr', anchor: 'after_fajr', at_time: null, must: false, goal_id: null, pillar: 'faith', done: false, builtin: 'fajr' },
      ...titles.map((title, i) => ({ id: `t${i}`, title, anchor: 'any_time' as const, at_time: null, must: false, goal_id: 'g1', pillar: 'health' as const, done: false })),
    ],
    result: null, yesterday: null, stats: { coins: 0, xp: 0, streak: 0, best_streak: 0 }, week: { on_track: 0, closed: 0 },
    family: null, has_goals: true, plan_month: null,
  } as MyDay;
}
function open(data: MyDay) {
  const view = renderApp('/today');
  view.queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), data);
  return view;
}

describe('PLACE-ACTIONS: Place your actions', () => {
  it('a moved member with 8 any-time actions gets the card, every chip starting on "Any time"', async () => {
    open(day(MOVED));
    const row = await screen.findByRole('region', { name: 'Actions with no time yet' });
    // M-30: one row on Today; the choices are in its sheet.
    expect(within(row).getByText('8 actions have no time yet.')).toBeTruthy();
    expect(within(row).queryByRole('radiogroup')).toBeNull();
    await userEvent.click(within(row).getByRole('button', { name: 'Set times' }));
    const card = screen.getByRole('dialog', { name: 'When do you do these?' });
    for (const title of MOVED) {
      const group = within(card).getByRole('radiogroup', { name: title });
      expect(within(group).getByRole('radio', { name: 'Any time' }).getAttribute('aria-checked')).toBe('true');
    }
    // The built-in prayers aren't hers to place.
    expect(within(card).queryByRole('radiogroup', { name: 'Fajr' })).toBeNull();
  });

  it('no card with fewer than 3 any-time actions', async () => {
    open(day(MOVED.slice(0, 2)));
    await screen.findByText('Do Istighfar');
    expect(screen.queryByRole('region', { name: 'Actions with no time yet' })).toBeNull();
  });

  it('Save sends only the ones she placed, and the card is gone for good', async () => {
    const user = userEvent.setup();
    open(day(MOVED));
    await user.click(await screen.findByRole('button', { name: 'Set times' }));
    const card = screen.getByRole('dialog', { name: 'When do you do these?' });
    await user.click(within(within(card).getByRole('radiogroup', { name: 'Gym workout' })).getByRole('radio', { name: 'After Asr' }));
    await user.click(within(within(card).getByRole('radiogroup', { name: 'Do Istighfar' })).getByRole('radio', { name: 'After Fajr' }));
    await user.click(within(card).getByRole('button', { name: 'Save' }));
    expect(vi.mocked(setActionTime).mock.calls).toEqual([['t0', 'after_fajr'], ['t3', 'after_asr']]);
    expect(screen.queryByRole('region', { name: 'Actions with no time yet' })).toBeNull();
    expect(JSON.parse(window.localStorage.getItem(`wmt.place-actions.${TEST_USER.id}`) ?? '{}').saved).toBe(true);
  });

  it('"Not now" hides it for today without saving anything', async () => {
    const user = userEvent.setup();
    open(day(MOVED));
    const card = await screen.findByRole('region', { name: 'Actions with no time yet' });
    await user.click(within(card).getByRole('button', { name: 'Not now' }));
    expect(screen.queryByRole('region', { name: 'Actions with no time yet' })).toBeNull();
    expect(setActionTime).not.toHaveBeenCalled();
  });
});

describe('PLACE-ACTIONS: When do you usually do this?', () => {
  it('the time on an action opens the sheet; Save sets its time from today', async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(`wmt.place-actions.${TEST_USER.id}`, JSON.stringify({ saved: true }));
    open(day(MOVED));
    await user.click(await screen.findByRole('button', { name: /^When do you usually do Gym workout\?/ }));
    const sheet = await screen.findByRole('dialog', { name: 'When do you usually do this?' });
    expect(within(sheet).getByText(/what counts doesn.t change/)).toBeTruthy();
    await user.click(within(sheet).getByRole('radio', { name: 'At a time' }));
    await user.clear(within(sheet).getByLabelText('Time'));
    await user.type(within(sheet).getByLabelText('Time'), '06:15');
    await user.click(within(sheet).getByRole('button', { name: 'Save' }));
    expect(setActionTime).toHaveBeenCalledWith('t3', 'at_time', '06:15');
    expect(screen.queryByRole('dialog', { name: 'When do you usually do this?' })).toBeNull();
  });

  it('a built-in prayer\'s time is only a time', async () => {
    open(day(MOVED));
    await screen.findByRole('checkbox', { name: /^Gym workout/ });
    expect(screen.getByRole('button', { name: /^When do you usually do Gym workout\?/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /do Fajr\?/ })).toBeNull();
  });

  it('a long press on the row opens it too, without ticking', async () => {
    window.localStorage.setItem(`wmt.place-actions.${TEST_USER.id}`, JSON.stringify({ saved: true }));
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      open(day(MOVED));
      const row = await screen.findByRole('checkbox', { name: /^Gym workout/ });
      const { fireEvent, act } = await import('@testing-library/react');
      fireEvent.pointerDown(row);
      await act(async () => { vi.advanceTimersByTime(600); });
      fireEvent.pointerUp(row);
      fireEvent.click(row);
      expect(await screen.findByRole('dialog', { name: 'When do you usually do this?' })).toBeTruthy();
      expect(screen.queryByRole('dialog', { name: 'Are you sure?' })).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
