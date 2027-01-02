import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { myDayKey, type MyDay } from '../../lib/today';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

// FIRST-PRAYER-DAY (Reviewer, #830 29 Dec 18:10, item 3): on a first prayer day the prayers aren't compulsory yet. With no
// actions of her own they are all there is to do: the header says "5 to go", never "0 to go", and nothing says
// "0 more for 80%".
const prayer = (key: string, title: string, done: boolean) =>
  ({ id: key, title, anchor: 'at_time', at_time: null, must: false, goal_id: null, pillar: 'faith', done, builtin: key });
function day(done: number, own: boolean, compulsory = false): MyDay {
  const keys: Array<[string, string]> = [['fajr', 'Fajr'], ['dhuhr', 'Jumu’ah'], ['asr', 'Asr'], ['maghrib', 'Maghrib'], ['isha', 'Isha']];
  return {
    day: '2027-01-01', now: '2027-01-01T04:30:00Z', lock_at: '2027-01-01T22:00:00Z', time_zone: 'Africa/Lagos', standard_pct: 80,
    tasks: [
      ...keys.map(([k, t], i) => prayer(k, t, i < done)),
      ...(own ? [{ id: 't1', title: 'Read 2 pages of Qur’an', anchor: 'after_fajr', at_time: null, must: false, goal_id: 'g1', pillar: 'faith', done: false }] : []),
    ],
    prayers: { due: 5, done, left: compulsory ? keys.slice(done).map(([k]) => k) : [], compulsory, own_total: own ? 1 : 0, own_done: 0 },
    result: null, yesterday: null, stats: { coins: 0, xp: 0, streak: 0, best_streak: 0 }, week: { on_track: 0, closed: 0 },
    family: null, has_goals: own, plan_month: null,
  } as unknown as MyDay;
}
const header = () => document.querySelector('header')?.textContent ?? document.body.textContent ?? '';

describe('FIRST-PRAYER-DAY: no actions of her own, the prayers not yet compulsory', () => {
  it('nothing ticked: "5 to go" in the header and "5 prayers left", never "0 to go" or "0 more for 80%"', async () => {
    const view = renderApp('/today');
    view.queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), day(0, false));
    expect(await screen.findByText('5 to go', {}, { timeout: 3000 })).toBeTruthy();
    expect(screen.queryByText(/prayers to go/)).toBeNull();
    expect(screen.getByText('5 prayers left')).toBeTruthy();
    expect(header()).not.toMatch(/0 to go/);
    expect(document.body.textContent).not.toMatch(/0 more for 80%/);
  });

  it('one ticked: the day counts already (as before), so no count is shown', async () => {
    const view = renderApp('/today');
    view.queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), day(1, false));
    expect(await screen.findByText('On track', {}, { timeout: 3000 })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/[0-9] to go|0 more for 80%/);
  });

  it('with an action of her own, as before: the 80% is her actions', async () => {
    const view = renderApp('/today');
    view.queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), day(0, true));
    expect(await screen.findByText(/of actions · 1 more for 80%/, {}, { timeout: 3000 })).toBeTruthy();
  });

  it('after the first day (compulsory): "5 to go" too, and "5 prayers left"', async () => {
    const view = renderApp('/today');
    view.queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), day(0, false, true));
    expect(await screen.findByText('5 to go', {}, { timeout: 3000 })).toBeTruthy();
    expect(screen.getByText('5 prayers left')).toBeTruthy();
  });
});

// SOLAH-WORDS (Muheez, via the Reviewer, 2 January): space_settings.prayers_compulsory off, on any day.
describe('SOLAH-WORDS: a prayer left unticked doesn’t count against the day', () => {
  it('her actions done and four prayers open: on track, and nothing says a prayer misses the day or is left', async () => {
    const view = renderApp('/today');
    const d = day(1, true);
    d.tasks.forEach((t) => { if (!t.builtin) t.done = true; });
    view.queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), d);
    expect(await screen.findByText('On track', {}, { timeout: 3000 })).toBeTruthy();
    expect(screen.getByText('1 of 5 · tick after you pray')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/all five|prayers? left|to go|the day is missed/i);
  });
  it('with the setting on, the old words are back', async () => {
    const view = renderApp('/today');
    view.queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), day(1, true, true));
    expect(await screen.findByText('1 of 5 · all five, every day', {}, { timeout: 3000 })).toBeTruthy();
  });
});
