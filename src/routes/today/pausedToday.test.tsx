import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { overdueKey, type OverdueItem } from '../../lib/overdue';
import { myDayKey, type MyDay } from '../../lib/today';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

// PAUSED-TODAY (Reviewer, #830 29 Dec 21:35, 2): while ticking is paused, Today isn't a to-do list. Made-up members only.
vi.mock('../../lib/overdue', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/overdue')>();
  return { ...real, fetchOverdue: vi.fn().mockResolvedValue([]) };
});
beforeEach(() => window.localStorage.clear());

const KEYS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as const;
const NAMES = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];
const ANCHORS = ['after_fajr', 'after_zuhr', 'after_asr', 'after_maghrib', 'after_isha'] as const;
const day = (own: number, prayers: number): MyDay => ({
  day: '2027-03-10', now: '2027-03-10T09:00:00Z', lock_at: '2027-03-10T22:00:00Z', time_zone: 'Africa/Lagos', standard_pct: 80,
  tasks: [
    ...KEYS.map((k, i) => ({ id: k, title: NAMES[i]!, anchor: ANCHORS[i]!, at_time: null, must: false, goal_id: null, pillar: 'faith' as const, done: i < prayers, builtin: k })),
    ...['Read', 'Walk', 'Write'].map((title, i) => ({ id: title, title, anchor: 'any_time' as const, at_time: null, must: false, goal_id: 'g1', pillar: 'faith' as const, done: i < own })),
  ],
  result: null, yesterday: null, stats: { coins: 46, xp: 2860, streak: 12, best_streak: 20 }, week: { on_track: 3, closed: 3 },
  family: null, has_goals: true, plan_month: null, prayers: { due: 5, done: prayers, left: KEYS.slice(prayers), compulsory: true, own_total: 3, own_done: own },
});
const note: OverdueItem = {
  id: 'i1', kind: 'reflection_note', day: '2027-03-09', due_at: '2027-03-10T08:00:00Z', status: 'open',
  submitted_via: null, note: null, amount_kobo: null, member_first_name: null, after_trial: null,
};
const fee: OverdueItem = { ...note, id: 's1', kind: 'membership_fee', amount_kobo: 500000, after_trial: false };

function open(today: MyDay, owed: OverdueItem[]) {
  const view = renderApp('/today');
  view.queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), today);
  view.queryClient.setQueryData(overdueKey(TEST_SPACE.id, TEST_USER.id), owed);
  return view;
}
const page = () => document.body.textContent ?? '';

describe('PAUSED-TODAY', () => {
  it.each([['the fee', fee], ['a voice note', note]])('%s: the header says so, and nothing counts what is left', async (_, item) => {
    open(day(0, 0), [item]);
    const alert = await screen.findByRole('region', { name: 'Ticking is paused' });
    expect(page()).toMatch(/Wed 10 Mar\u00a0· Ticking is paused/);
    expect(page()).not.toMatch(/to go|more for|prayers left|0 of 3|0 of 5/);
    expect(page()).toContain('of actions so far');
    // The reason and its button come first: before the dial, the buddy and the list.
    const hero = screen.getByRole('region', { name: /^Your day, until/ });
    expect(hero.firstElementChild).toBe(alert);
  });

  it('the prayers stay, as a plain list with nothing to tick, and one ticked before the pause still says so', async () => {
    open(day(2, 1), [note]);
    const prayers = await screen.findByRole('region', { name: 'Prayers' });
    await screen.findByRole('region', { name: 'Ticking is paused' });
    const rows = within(screen.getByRole('region', { name: 'Prayers' })).getAllByRole('listitem').map((li) => li.textContent);
    expect(rows).toEqual(['Fajrticked', 'Dhuhr', 'Asr', 'Maghrib', 'Isha']);
    expect(within(prayers).queryAllByRole('checkbox')).toEqual([]);
    expect(page()).toContain('Paused · 2 of 3 done');
  });

  it('80% reached before the pause: no "the day counts", which only the close can say', async () => {
    open(day(3, 5), [note]);
    await screen.findByRole('region', { name: 'Ticking is paused' });
    expect(page()).not.toMatch(/The day counts|Perfect day|On track/);
  });

  it('nothing owed: Today is as it was', async () => {
    open(day(0, 0), []);
    expect((await screen.findAllByRole('checkbox', { name: /Fajr/ })).length).toBe(1);
    expect(page()).toMatch(/Wednesday 10 March|Wed 10 March/);
    expect(page()).toMatch(/to go/);
    expect(page()).toMatch(/3 more for 80%/);
    expect(screen.queryByRole('region', { name: 'Ticking is paused' })).toBeNull();
  });

  it('once the day has locked, the way back is above the list again', async () => {
    open({ ...day(0, 0), now: '2027-03-10T22:30:00Z', lock_at: '2027-03-10T22:00:00Z' }, [note]);
    const alert = await screen.findByRole('region', { name: 'Ticking is paused' });
    expect(alert.closest('[data-sky-panel]')).toBeNull();
    expect(page()).toContain('Locked');
  });
});
