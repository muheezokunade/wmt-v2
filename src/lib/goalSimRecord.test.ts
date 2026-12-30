// GOAL-SIM 2: what's read of a member's record, and what's kept of it. An excused day never leaves the reader.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays } from './simulator/core';

type Row = Record<string, unknown>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- rows of any table, and my_excused_actions' list of ids
const db = vi.hoisted(() => ({ tables: {} as Record<string, any[]>, asked: [] as Array<{ table: string; eq: Row }>, writes: 0 }));
vi.mock('./supabase', () => {
  const from = (table: string) => {
    const eq: Row = {};
    let rows = [...(db.tables[table] ?? [])];
    let one = false;
    const keep = (f: (r: Row) => boolean) => { rows = rows.filter(f); return q; };
    const write = () => { db.writes++; return q; };
    const q: Record<string, unknown> = {
      select: () => q, or: () => q, order: () => q, limit: (n: number) => { rows = rows.slice(0, n); return q; },
      range: (a: number, b: number) => { rows = rows.slice(a, b + 1); return q; },
      eq: (k: string, v: unknown) => { eq[k] = v; return keep((r) => !(k in r) || r[k] === v); },
      is: (k: string, v: unknown) => keep((r) => (r[k] ?? null) === v), in: (k: string, v: unknown[]) => keep((r) => v.includes(r[k])),
      gte: (k: string, v: string) => keep((r) => String(r[k]) >= v), lte: (k: string, v: string) => keep((r) => String(r[k]) <= v), lt: (k: string, v: string) => keep((r) => String(r[k]) < v),
      maybeSingle: () => { one = true; return q; }, insert: write, update: write, upsert: write, delete: write,
      then: (done: (r: unknown) => unknown) => { db.asked.push({ table, eq }); return Promise.resolve(done({ data: one ? rows[0] ?? null : rows, error: null })); },
    };
    return q;
  };
  return { supabase: () => ({ from, rpc: (name: string) => Promise.resolve({ data: name === 'my_excused_actions' ? db.tables.marked ?? [] : null, error: null }) }) };
});
const { goalSimLines } = await import('./goalSimRecord');

const today = '2027-03-31';
const back = (n: number) => addDays(today, -n);
const days = (from: number, to: number) => Array.from({ length: from - to + 1 }, (_, i) => back(from - i));
const task = (id: string, series: string, more: Row = {}) => ({ id, series_id: series, goal_id: 'g1', title: 'Read 10 pages of a book', schedule: 'daily', days: null, amount: 10, target: null, must: false, anchor: 'any_time', at_time: null, effective_from: '2027-01-01', effective_to: null, builtin: null, one_off: false, ...more });
const done = (id: string, on: string[]) => on.map((day) => ({ task_id: id, day, done: true }));
const closed = (on: string[], status = 'met') => on.map((day) => ({ day, status, blocked: false }));

beforeEach(() => {
  db.asked = []; db.writes = 0;
  db.tables = {
    goals: [{ id: 'g1', month: '2027-03-01', pillar: 'learning', title: 'Read more books', target_value: 240, target_unit: 'pages', dropped_from: null }],
    tasks: [task('t1', 's1')], task_days: done('t1', days(30, 11)), day_results: closed(days(90, 1)),
  };
});
const read = (day = today, month?: string) => goalSimLines('space', 'me', day, month);

describe('GOAL-SIM 2: the reader', () => {
  it('what they logged this year, and their own pace over 30 days', async () => {
    const { lines } = await read();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ key: 'goal:g1', unit: 'pages', recorded: { amount: 200, from: '2027-01-01' }, ownRate: 0.65 });
  });

  it('a pause, leave, a free or pardoned day and an excused one leave the same pace, and no trace of which', async () => {
    // Ten days without a tick, left out four different ways.
    const reasons: Array<() => void> = [
      () => { db.tables.day_results = closed(days(90, 11)); }, // no counted result at all
      () => { db.tables.day_results = [...closed(days(90, 11)), ...closed(days(10, 6), 'leave'), ...closed(days(5, 1), 'pardoned')]; },
      () => { db.tables.pause_requests = [{ series_ids: ['s1'], effective_from: back(10), end_day: back(1), status: 'approved', all_actions: false }]; },
      () => { db.tables.marked = ['t1']; db.tables.excused_periods = [{ starts_on: back(10), ends_on: today, ended_early_on: null }]; },
    ];
    const said: string[] = [];
    for (const reason of reasons) {
      db.tables = { ...db.tables, day_results: closed(days(90, 1)), pause_requests: [], marked: [], excused_periods: [] };
      reason();
      const got = await read();
      expect(got.lines[0]!.ownRate).toBe(1);
      said.push(JSON.stringify(got));
    }
    expect(new Set(said).size).toBe(1);
    expect(said[0]).not.toMatch(/excus|pardon|leave|starts_on|marked/i);
    // Only the start of the year and today are days in it: no day of theirs, and no count of days.
    expect(new Set(said[0]!.match(/\d{4}-\d{2}-\d{2}/g))).toEqual(new Set([today, '2027-01-01']));
  });

  it('an excused day still to come takes nothing off the days ahead', async () => {
    db.tables.marked = ['t1'];
    db.tables.excused_periods = [{ starts_on: today, ends_on: addDays(today, 9), ended_early_on: null }];
    expect((await read()).lines[0]).toMatchObject({ off: [], offFor: {} });
  });

  it('a booked pause and a day off still to come do', async () => {
    db.tables.pauses = [{ start_day: addDays(today, 5), end_day: addDays(today, 11), cancelled_at: null }];
    db.tables.leave_days = [{ day: addDays(today, 20), status: 'booked' }];
    db.tables.pause_requests = [{ series_ids: ['s1'], effective_from: addDays(today, 30), end_day: addDays(today, 40), status: 'approved', all_actions: false }];
    expect((await read()).lines[0]).toMatchObject({
      off: [{ from: addDays(today, 5), to: addDays(today, 11) }, { from: addDays(today, 20), to: addDays(today, 20) }],
      offFor: { s1: [{ from: addDays(today, 30), to: addDays(today, 40) }] } });
  });

  it('asks only for their own rows, and writes nothing', async () => {
    await read();
    for (const { table, eq } of db.asked.filter((a) => a.table !== 'free_days' && !(a.table === 'tasks' && !a.eq.owner_id))) {
      expect([table, eq.user_id ?? eq.owner_id]).toEqual([table, 'me']);
    }
    expect(db.writes).toBe(0);
  });

  it('a past month, as it was on its last day', async () => {
    db.tables.goals = [...db.tables.goals!, { ...db.tables.goals![0], id: 'g0', month: '2027-02-01' }];
    db.tables.tasks = [...db.tables.tasks!, task('t0', 's1', { goal_id: 'g0', effective_to: '2027-02-28' })];
    db.tables.task_days = [...done('t0', days(58, 32)), ...done('t1', days(30, 1))];
    const { today: asOf, lines } = await read('2027-02-28', '2027-02-01');
    expect(asOf).toBe('2027-02-28');
    expect(lines.map((l) => [l.key, l.recorded])).toEqual([['goal:g0', { amount: 270, from: '2027-01-01' }]]); // nothing ticked in March
  });

  it('their reading from the page tracker, once', async () => {
    db.tables.goals = [{ ...db.tables.goals![0], pillar: 'faith', title: 'Finish the Qur’an' }];
    db.tables.tasks = [task('t1', 's1', { title: 'Read 2 pages of Qur’an' })];
    db.tables.quran_reading_days = days(40, 1).map((day) => ({ day, pages: 3 }));
    db.tables.quran_profiles = [{ reader_action_series: 's1' }];
    const linked = await read();
    expect([linked.lines.map((l) => l.key), linked.lines[0]!.ownPerDay, linked.asks]).toEqual([['page-tracker'], 3, []]);
    db.tables.quran_profiles = [];
    expect((await read()).asks.map((l) => l.key)).toEqual(['goal:g1']);
  });

  it('days that didn’t count never slow the tracker’s pace, and nothing says so', async () => {
    db.tables.goals = []; db.tables.tasks = []; db.tables.task_days = [];
    db.tables.quran_reading_days = days(60, 11).map((day) => ({ day, pages: 3 }));
    const slowed = (await read()).lines[0]!.ownPerDay!;
    expect(slowed).toBeLessThan(2.2);
    const said: string[] = [];
    for (const [table, rows] of [['day_results', closed(days(10, 1), 'pardoned')], ['day_results', closed(days(10, 1), 'paused')], ['excused_periods', [{ starts_on: back(10), ends_on: today, ended_early_on: null }]]] as const) {
      db.tables = { ...db.tables, day_results: [], excused_periods: [], [table]: rows as Row[] };
      const got = await read();
      expect(got.lines[0]!.ownPerDay).toBe(3);
      said.push(JSON.stringify(got));
    }
    expect(new Set(said).size).toBe(1);
  });
});
