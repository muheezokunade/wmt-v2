import { addDays } from '../../lib/simulator/core';
import type { SimLines } from '../../lib/simulator/lines';
import { projectLine, type SimLine } from '../../lib/simulator/projection';
import { snapshotOf, yearEnd, type Snapshot } from '../../lib/simulator/change';
import type { Goal } from '../../lib/goals';

/** GOAL-SIM 2: made-up goals and what a made-up member logged. /dev/goals/future?future, and ?future=new for nothing logged yet. */
type Act = [series: string, title: string, amount: number, schedule: 'daily' | 'weekdays' | 'days', days?: number[]];
const GOALS: ReadonlyArray<{ id: string; title: string; pillar: Goal['pillar']; target: number; unit: string; act: Act; logged: number; own: number | null; activity?: SimLine['activity'] }> = [
  { id: 'f1', title: 'Memorise Juz Amma', pillar: 'faith', target: 20, unit: 'ayat', act: ['fs1', 'Memorise 2 new ayat', 2, 'days', [1, 3, 5]], logged: 212, own: 0.7, activity: 'quran-memorising' },
  { id: 'f2', title: 'Walk after Asr', pillar: 'health', target: 600, unit: 'minutes', act: ['fs2', 'Walk 20 minutes', 20, 'daily'], logged: 5240, own: 0.85 },
  { id: 'f3', title: 'Read more books', pillar: 'learning', target: 240, unit: 'pages', act: ['fs3', 'Read 10 pages of a book', 10, 'daily'], logged: 1890, own: 0.6 },
  { id: 'f4', title: 'Learn to sew', pillar: 'learning', target: 240, unit: 'minutes', act: ['fs4', 'Sewing practice', 30, 'days', [6, 0]], logged: 0, own: null },
  { id: 'f5', title: 'Save for the house', pillar: 'work', target: 20000, unit: 'naira', act: ['fs5', 'Put ₦1,000 aside', 1000, 'weekdays'], logged: 184000, own: 0.9 },
];

export function sampleFutureGoals(month: string): Goal[] {
  return GOALS.map((g, i): Goal => ({
    id: g.id, month, pillar: g.pillar, title: g.title, why: null, target_value: g.target, target_unit: g.unit, position: i, dropped_from: null,
    actions: [{ id: `${g.id}a`, series_id: g.act[0], title: g.act[1], amount: g.act[2], schedule: g.act[3], days: g.act[4] ?? null, anchor: 'any_time', at_time: null, must: false }],
  }));
}

export function sampleFutureLines(today: string, fresh: boolean): SimLines {
  const from = `${today.slice(0, 4)}-01-01`;
  const off = [{ from: addDays(today, 40), to: addDays(today, 46) }];
  const line = (g: (typeof GOALS)[number]): SimLine => ({
    key: `goal:${g.id}`, goal: { id: g.id, title: g.title, pillar: g.pillar }, activity: g.activity ?? 'general', unit: g.unit,
    recorded: { amount: fresh ? 0 : g.logged, from }, ownRate: fresh ? null : g.own, off: fresh ? [] : off,
    counts: [{ series: g.act[0], title: g.act[1], amount: g.act[2], schedule: g.act[3] === 'days' ? { kind: 'days', days: g.act[4]! } : { kind: g.act[3] } }],
    ...(g.activity === 'quran-memorising' ? { most: 6236 - g.logged } : {}),
  });
  if (fresh) return { today, lines: GOALS.map(line), asks: [], off: [] };
  const tracker: SimLine = { key: 'page-tracker', goal: null, activity: 'quran-reading', unit: 'pages', recorded: { amount: 1096, from }, ownRate: null, ownPerDay: 3.2, off, counts: [] };
  const ask: SimLine = { ...line(GOALS[2]!), key: 'goal:f6', goal: { id: 'f6', title: 'Read the Qur’an daily', pillar: 'faith' }, activity: 'quran-reading',
    counts: [{ series: 'fs6', title: 'Read 2 pages of Qur’an', amount: 2, schedule: { kind: 'daily' } }], recorded: { amount: 520, from } };
  return { today, lines: [tracker, ...GOALS.map(line)], asks: [ask], off };
}

/** GOAL-SIM 3: where the same goals were heading on the 2nd of the month: the walk was kept less often, the book was 8 pages a time, and sewing wasn't there yet. */
export function sampleSnapshots(today: string): Snapshot[] {
  const day = `${today.slice(0, 7)}-02`;
  return sampleFutureLines(today, false).lines.flatMap((line) => {
    if (line.goal?.id === 'f4') return [];
    const then: SimLine = {
      ...line, recorded: { ...line.recorded, amount: line.recorded.amount * 0.93 }, ownRate: line.goal?.id === 'f2' ? 0.65 : line.ownRate,
      counts: line.counts.map((c) => (line.goal?.id === 'f3' ? { ...c, amount: 8 } : c)),
    };
    return snapshotOf(projectLine(then, { kind: 'own', otherwise: 0.8 }, day, yearEnd(day))) ?? [];
  });
}
