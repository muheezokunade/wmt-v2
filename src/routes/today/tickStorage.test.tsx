import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isBusy } from '../../app/appUpdate';
import * as ticks from '../../lib/ticks';
import { myDayKey, type MyDay } from '../../lib/today';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

// TICK-STORAGE (second audit): a full phone. Before this the tap vanished, with nothing sent and nothing said.
vi.mock('../../lib/ticks', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/ticks')>();
  return { ...real, unsavedFor: vi.fn(() => new Set()), pendingFor: vi.fn(() => new Map()), queueTick: vi.fn(),
    flushTicks: vi.fn().mockResolvedValue({ sent: 0, refused: [], offline: true }) };
});

const today: MyDay = {
  day: '2027-03-10', now: '2027-03-10T12:00:00Z', lock_at: '2027-03-10T22:00:00Z', time_zone: 'Africa/Lagos', standard_pct: 80,
  tasks: [
    { id: 't1', title: 'Call Mum', anchor: 'any_time', at_time: null, must: false, goal_id: 'g1', pillar: 'faith', done: false },
    { id: 't2', title: 'Read 2 pages', anchor: 'any_time', at_time: null, must: false, goal_id: 'g1', pillar: 'faith', done: false },
  ],
  result: null, yesterday: null, stats: { coins: 46, xp: 2860, streak: 12, best_streak: 20 }, week: { on_track: 3, closed: 3 },
  family: null, has_goals: true, plan_month: null,
};

/** A phone that can't store the tap: it's held in memory until `server` takes it. */
function fullPhone() {
  const held = new Map<string, boolean>();
  vi.mocked(ticks.queueTick).mockImplementation((tick) => {
    held.set(tick.taskId, tick.done);
    return { tick: { ...tick, id: 'm1', tickedAt: '2027-03-10T12:00:00Z' }, saved: false };
  });
  vi.mocked(ticks.pendingFor).mockImplementation(() => new Map(held));
  vi.mocked(ticks.unsavedFor).mockImplementation(() => new Set(held.keys()));
  return held;
}

beforeEach(() => window.localStorage.clear());
afterEach(() => vi.clearAllMocks());

describe('TICK-STORAGE: Today says when a tap is not saved', () => {
  it('the action stays ticked with "Not saved · Retry" on it alone, and Retry sends it', async () => {
    const user = userEvent.setup();
    const held = fullPhone();
    const view = renderApp('/today');
    view.queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), today);
    await user.click(await screen.findByRole('checkbox', { name: /Call Mum/ }));
    await user.click(await screen.findByRole('button', { name: 'Yes, Alhamdulillah' }));
    expect(screen.getByRole('checkbox', { name: /Call Mum/ }).getAttribute('aria-checked')).toBe('true');
    expect(await screen.findByText('Not saved')).toBeTruthy();
    const retry = screen.getByRole('button', { name: 'Retry saving Call Mum' });
    expect(screen.queryByRole('button', { name: 'Retry saving Read 2 pages' })).toBeNull();
    act(() => (document.activeElement as HTMLElement | null)?.blur());
    expect(isBusy(), 'the app does not reload itself for an update meanwhile').toBe(true);

    vi.mocked(ticks.flushTicks).mockImplementation(async (_user, _now, onSent) => {
      await onSent?.({ id: 'm1', userId: TEST_USER.id, taskId: 't1', day: '2027-03-10', done: true, tickedAt: '2027-03-10T12:00:00Z' });
      held.clear();
      return { sent: 1, refused: [], offline: false };
    });
    await user.click(retry);
    await waitFor(() => expect(screen.queryByText('Not saved')).toBeNull());
    // TODAY-DONE: saved now, it folds into the done row.
    await user.click(screen.getByRole('button', { name: /^\d+ done ·/ }));
    expect(screen.getByRole('checkbox', { name: /Call Mum/ }).getAttribute('aria-checked')).toBe('true');
    expect(isBusy()).toBe(false);
  });

  it('an ordinary offline tap, safely on the phone, says nothing', async () => {
    const view = renderApp('/today');
    vi.mocked(ticks.flushTicks).mockResolvedValue({ sent: 0, refused: [], offline: true });
    vi.mocked(ticks.pendingFor).mockImplementation(() => new Map([['t1', true]]));
    vi.mocked(ticks.unsavedFor).mockImplementation(() => new Set());
    view.queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), today);
    // TODAY-DONE: safely on the phone, it's done: in the done row, with nothing said.
    const fold = await screen.findByRole('button', { name: /^\d+ done ·/ });
    act(() => { fold.click(); });
    expect((await screen.findByRole('checkbox', { name: /Call Mum/ })).getAttribute('aria-checked')).toBe('true');
    expect(screen.queryByText('Not saved')).toBeNull();
  });
});
