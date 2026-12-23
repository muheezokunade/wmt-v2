import { screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as missed from '../../lib/missed';
import { missItemsKey, type MissItem } from '../../lib/missed';
import { overdueCard, overdueKey, type OverdueItem } from '../../lib/overdue';
import { myDayKey, whyYesterday, type MyDay } from '../../lib/today';
import { undoMissedKey, type MissedDay } from '../../lib/undoMissed';
import { queueKey, type QueueItem } from '../../lib/adminMissed';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

// WHY-MISSED (#27, 23 Dec): someone did exactly 80% with a MUST left open, and neither they nor the admin could tell why
// the day was missed. The reason is the server's; the app only says it, and never which action.
beforeEach(() => window.localStorage.clear());
afterEach(() => vi.clearAllMocks());

const day = (yesterday: MyDay['yesterday']): MyDay => ({
  day: '2027-03-10', now: '2027-03-10T06:00:00Z', lock_at: '2027-03-10T22:00:00Z', time_zone: 'Africa/Lagos', standard_pct: 80,
  tasks: [{ id: 't1', title: 'Pray Fajr on time', anchor: 'at_time', at_time: '05:20', must: true, goal_id: 'g1', pillar: 'faith', done: false }],
  result: null, yesterday, stats: { coins: 46, xp: 2860, streak: 0, best_streak: 20 }, week: { on_track: 1, closed: 2 },
  family: null, has_goals: true, plan_month: null,
});
const MUST = { status: 'missed' as const, pct: 80, reason: 'must' as const };
const note: MissItem = {
  id: 'i1', space_id: TEST_SPACE.id, owner_id: TEST_USER.id, member_id: TEST_USER.id, day: '2027-03-09', kind: 'reflection_note',
  due_at: '2027-03-10T08:00:00Z', min_seconds: 300, amount_kobo: null, status: 'open', note: null, submitted_at: null, member: { first_name: 'Amina', gender: 'sister' },
};
const overdue: OverdueItem = {
  id: 'i1', kind: 'reflection_note', day: '2027-03-09', due_at: '2027-03-10T08:00:00Z', status: 'open',
  submitted_via: null, note: null, amount_kobo: null, member_first_name: null, after_trial: null,
};

describe('WHY-MISSED: the sentence', () => {
  it('says the close’s own reason', () => {
    expect(whyYesterday(MUST, 80)).toBe('You did 80%, but a MUST was left open.');
    // "but" would say 60% was enough.
    expect(whyYesterday({ ...MUST, pct: 60 }, 80)).toBe('You did 60%, and a MUST was left open.');
    expect(whyYesterday({ status: 'missed', pct: 60, reason: 'under' }, 80)).toBe('You did 60%, and a day needs 80%.');
    expect(whyYesterday({ status: 'missed', pct: 100, reason: 'overdue' }, 80)).toBe('Something was overdue when ticking closed, so the day didn’t count.');
  });

  it('says nothing it isn’t sure of', () => {
    expect(whyYesterday(null, 80)).toBeNull();
    expect(whyYesterday({ status: 'met', pct: 90, reason: null }, 80)).toBeNull();
    expect(whyYesterday({ status: 'missed', pct: 60 }, 80)).toBeNull(); // a read without the reason
    expect(whyYesterday({ status: 'missed', pct: 75, reason: 'under' }, 70)).toBeNull(); // the group has asked for less since
  });

  it('only on my own voice note for that day', () => {
    const why = { day: '2027-03-09', text: 'Because.' };
    const now = Date.parse('2027-03-10T06:00:00Z');
    expect(missed.missCard([note], 'Africa/Lagos', now, why)?.text).toBe('You missed yesterday. Because. Record your voice note by 9:00am today.');
    expect(missed.missCard([{ ...note, day: '2027-03-08' }], 'Africa/Lagos', now, why)?.text).not.toContain('Because');
    expect(missed.missCard([{ ...note, kind: 'buddy_note', member_id: 'u2' }], 'Africa/Lagos', now, why)?.text).not.toContain('Because');
    expect(missed.missCard([{ ...note, kind: 'donation', amount_kobo: 500000 }], 'Africa/Lagos', now, why)?.text).not.toContain('Because');
    expect(overdueCard([overdue], 'Africa/Lagos', true, why)?.text).toBe("Your voice note for Tue 9 Mar, due 9:00am Wed 10 Mar. Because. Ticking is paused until it's done.");
    for (const other of [{ ...overdue, kind: 'buddy_note' as const }, { ...overdue, kind: 'donation' as const }, { ...overdue, day: '2027-03-08' }]) {
      expect(overdueCard([other], 'Africa/Lagos', true, why)?.text).not.toContain('Because');
    }
  });
});

describe('WHY-MISSED: on the screens', () => {
  function today(owed: OverdueItem[]) {
    const { queryClient } = renderApp('/today');
    queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), day(MUST));
    queryClient.setQueryData(missItemsKey(TEST_SPACE.id, TEST_USER.id), [note]);
    queryClient.setQueryData(overdueKey(TEST_SPACE.id, TEST_USER.id), owed);
  }

  it('Today, once the voice note is overdue', async () => {
    today([overdue]);
    expect(await screen.findByText("Your voice note for Tue 9 Mar, due 9:00am Wed 10 Mar. You did 80%, but a MUST was left open. Ticking is paused until it's done.")).toBeTruthy();
  });

  const item: QueueItem = {
    id: 'q1', owner_id: 'm1', member_id: 'm1', day: '2027-03-09', kind: 'reflection_note', due_at: '2027-03-10T08:00:00Z', min_seconds: 300, amount_kobo: null,
    status: 'submitted', note: null, submitted_at: '2027-03-10T07:40:00Z', bailed_at: null, confirmed_at: null, file_id: null,
    owner: { first_name: 'Halimah', time_zone: 'Africa/Lagos' }, member: { first_name: 'Halimah' }, file: null, pct: 80,
  };
  function admin(reason: MissedDay['reason'], over: Partial<MissedDay> = {}) {
    const { queryClient } = renderApp('/admin/missed-days', { spaces: [{ ...TEST_SPACE, role: 'admin' }] });
    queryClient.setQueryData(queueKey(TEST_SPACE.id), { items: [item], blocked3: [] });
    queryClient.setQueryData(undoMissedKey(TEST_SPACE.id), { undone: [], missed: [
      { day: '2027-03-09', done: 4, total: 5, pct: 80, reason, blocked: false, must_missed: true, pardon_open: false, own: false, member: { id: 'm1', first_name: 'Halimah' }, ...over }] });
  }

  it.each([['must', 'a MUST was left open'], ['overdue', 'something was overdue'], ['under', 'not enough was done']] as const)('an admin reads it in the row and in the open item: %s', async (reason, words) => {
    admin(reason);
    expect(await screen.findByText(`Missed Tue 9 Mar (scored 80%): ${words} · 1 item`)).toBeTruthy();
    expect(screen.getByRole('heading', { name: `Missed Tue 9 Mar (scored 80%): ${words}` })).toBeTruthy();
  });

  it('without the reason, or for another day, the row reads as before', async () => {
    admin('must', { day: '2027-03-08' });
    expect(await screen.findByText('Missed Tue 9 Mar (scored 80%) · 1 item')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Missed Tue 9 Mar (scored 80%)' })).toBeTruthy();
  });
});
