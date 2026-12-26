import { act, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { OverdueItem } from '../../lib/overdue';
import { queueTick } from '../../lib/ticks';
import { myDayKey, type MyDay } from '../../lib/today';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

// OFFLINE-REFUSED: a tick made offline reaches the server while something is overdue. It used to be dropped for good. The
// real queue and the real screen, with a made-up server.
const server = vi.hoisted(() => ({ refuse: 'ticking_blocked' as string | null, owed: [] as unknown[], day: null as unknown, sent: [] as string[] }));
vi.mock('../../lib/supabase', async (importOriginal) => {
  const rpc = async (name: string, args: { p_mutation: string; p_task: string }) => {
    if (name === 'my_day') return { data: server.day, error: null };
    if (name === 'my_overdue_items') return { data: server.owed, error: null };
    if (name !== 'set_task_done') return { data: null, error: { message: 'not here' } };
    server.sent.push(args.p_mutation);
    if (server.refuse) return { data: null, error: { message: server.refuse } };
    const day = server.day as MyDay;
    server.day = { ...day, tasks: day.tasks.map((t) => (t.id === args.p_task ? { ...t, done: true } : t)) };
    return { data: {}, error: null };
  };
  const none: unknown = new Proxy(() => none, { get: (_t, key) => (key === 'then' ? (ok: (v: unknown) => void) => ok({ data: null, error: { message: 'not here' } }) : none), apply: () => none });
  return { ...(await importOriginal<typeof import('../../lib/supabase')>()), supabase: () => ({ rpc, from: () => none, channel: () => none, removeChannel: () => undefined }) };
});

const day: MyDay = {
  day: '2027-03-10', now: '2027-03-10T12:00:00Z', lock_at: '2027-03-10T22:00:00Z', time_zone: 'Africa/Lagos', standard_pct: 80,
  tasks: [{ id: 't2', title: 'Read 2 pages', anchor: 'any_time', at_time: null, must: false, goal_id: 'g1', pillar: 'faith', done: false }],
  result: null, yesterday: null, stats: { coins: 46, xp: 2860, streak: 12, best_streak: 20 }, week: { on_track: 3, closed: 3 },
  family: null, has_goals: true, plan_month: null,
};
const note: OverdueItem = {
  id: 'i1', kind: 'reflection_note', day: '2027-03-09', due_at: '2027-03-10T08:00:00Z', status: 'open',
  submitted_via: null, note: null, amount_kobo: null, member_first_name: null, after_trial: null,
};
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 30)); });
const back = async () => { act(() => void window.dispatchEvent(new Event('online'))); await settle(); };

beforeEach(() => { window.localStorage.clear(); Object.assign(server, { refuse: 'ticking_blocked', owed: [note], day, sent: [] }); });
afterEach(() => vi.clearAllMocks());

async function arrives() {
  const { tick } = queueTick({ userId: TEST_USER.id, taskId: 't2', day: day.day, done: true, spaceId: TEST_SPACE.id });
  const view = renderApp('/today');
  view.queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), day);
  expect(await screen.findByText("A tick is waiting. Do your voice note for Tue 9 Mar before ticking closes, and it will count.")).toBeTruthy();
  return tick;
}

it('OFFLINE-REFUSED: it waits, isn’t shown as done, and goes through by itself once ticking opens', async () => {
  const tick = await arrives();
  expect(screen.queryByRole('checkbox', { name: /Read 2 pages/, checked: true })).toBeNull();
  server.refuse = null;
  server.owed = [];
  await back();
  expect(new Set(server.sent), 'the same tick each time').toEqual(new Set([tick.id]));
  expect((server.day as MyDay).tasks[0]?.done).toBe(true);
  expect(window.localStorage.getItem('wmt.pending-ticks.v1')).toBeNull();
  const sent = server.sent.length;
  await back();
  expect(server.sent.length, 'and then nothing more is sent').toBe(sent);
});

it('OFFLINE-REFUSED: if the day has locked by then, the member is told', async () => {
  await arrives();
  server.refuse = 'day_locked';
  await back();
  expect(screen.getByText("A tick wasn't saved: that day had already locked.")).toBeTruthy();
  expect(window.localStorage.getItem('wmt.pending-ticks.v1')).toBeNull();
});
