// MY-PROGRESS: everything the pages say, worked out from the member's own rows. This is docs/design/my-progress/findings.mjs
// (the approved rules) in TypeScript, with one change: a missing time is skipped by `!= null`, not by truthiness, so a real 0
// would count and a null never does (Claude 5, #830 13:25). A finding with too little behind it is null, and its line or
// page is left out, never guessed (rule 3).
import type { Area, MyProgressRows, ProgressAct, ProgressDay, ProgressGoal } from './types';

export const WD = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;
const NUM = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
export const words = (n: number) => NUM[n] ?? String(n);
export const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
export const plural = (n: number, one: string, many = one + 's') => `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`;
const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
const med = (a: number[]) => (a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)]! : null);
/** 13.75 → "1:45pm"; past midnight (24.5) reads as "12:30am". */
export function clock(h: number) {
  const m = Math.round(h * 4) * 15, H = Math.floor(m / 60) % 24, q = m % 60;
  return `${(H + 11) % 12 + 1}${q ? ':' + String(q).padStart(2, '0') : ''}${H < 12 ? 'am' : 'pm'}`;
}
const counts = (d: ProgressDay) => d.status !== 'out' && d.status !== 'before';
const timed = (a: ProgressAct): a is ProgressAct & { at: number } => a.at != null;

export type Rate = { n: number; of: number; v: number };
export type GoalFinding = ProgressGoal & Rate;

/** PRAYERS-APART (Reviewer, #830 28 Dec 00:59): the first day of this month under the new rule, when the start date falls
 *  inside it (not on the 1st); averages of a day's % take only days from it. Null when the month is wholly on one side. */
export function apartDayIn(r: MyProgressRows): number | null {
  if (!r.apart_from || r.apart_from <= r.month || r.apart_from.slice(0, 7) !== r.month.slice(0, 7)) return null;
  return Number(r.apart_from.slice(8, 10));
}

/** PRAYERS-APART: the history shows a month before the start date and one with days from it on. */
export function spansApart(r: MyProgressRows): boolean {
  const from = r.apart_from;
  if (!from) return false;
  const lastDay = (iso: string) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + 1, 0); return d.toISOString().slice(0, 10); };
  const all = [...r.months.map(([iso]) => iso), r.month];
  return all.some((m) => lastDay(m) < from) && all.some((m) => lastDay(m) >= from);
}

/** PRAYERS-APART: in the history (r.months, then r.month), the index of the first month with days from the start date on. */
export function apartIndex(r: MyProgressRows): number {
  const from = r.apart_from;
  const all = [...r.months.map(([iso]) => iso), r.month];
  if (!from) return 0;
  const lastDay = (iso: string) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + 1, 0); return d.toISOString().slice(0, 10); };
  const i = all.findIndex((m) => lastDay(m) >= from);
  return i < 0 ? all.length : i;
}

export function findings(r: MyProgressRows) {
  const c = r.days.filter(counts), on = c.filter((d) => d.status !== 'missed'), miss = c.filter((d) => d.status === 'missed');
  // The weekday average and the mean of a day's %: from the start date on, when it falls inside this month.
  const from = apartDayIn(r), cPct = from == null ? c : c.filter((d) => d.d >= from), missPct = cPct.filter((d) => d.status === 'missed');
  const perfect = c.filter((d) => d.status === 'perfect');
  let run = 0, best = 0;
  for (const d of r.days) { if (d.status === 'missed') run = 0; else if (counts(d)) best = Math.max(best, ++run); }
  const week = WD.map((n, i) => {
    const x = cPct.filter((d) => d.wd === i);
    return { n, i, days: x.length, v: Math.round(avg(x.map((d) => d.pct ?? 0))), miss: missPct.filter((d) => d.wd === i).length };
  });
  const rated = week.filter((x) => x.days >= 3);
  const top = [...rated].sort((a, b) => b.v - a.v)[0] ?? null, lowest = [...rated].sort((a, b) => a.v - b.v)[0] ?? null;
  // When they were halfway through their day: the time of the done action that reached half the day's actions. Needs 3 days.
  const half = (ds: ProgressDay[]) => {
    const t = ds.map((d) => d.acts.filter((a) => a.done).filter(timed).map((a) => a.at).sort((a, b) => a - b)[Math.ceil(d.acts.length / 2) - 1])
      .filter((x): x is number => x != null);
    return t.length >= 3 ? med(t) : null;
  };
  const rate = (k: string): Rate => {
    const a = c.flatMap((d) => d.acts.filter((x) => x.k === k)), n = a.filter((x) => x.done).length;
    return { n, of: a.length, v: a.length ? Math.round(n / a.length * 100) : 0 };
  };
  const goals: GoalFinding[] = r.goals.map((g) => ({ ...g, ...rate(g.id) })).filter((g) => g.of > 0).sort((a, b) => b.v - a.v);
  const last = (g: GoalFinding) => g.before[1];
  const slip = goals.filter((g) => g.v < 60 || (last(g) != null && last(g)! - g.v >= 10))
    .sort((a, b) => (a.v - (last(a) ?? 100)) - (b.v - (last(b) ?? 100)))[0] ?? null;
  // The habit that goes with good days: 3 days with it and 3 without; a MUST always fails a day, so it says nothing here.
  const share = (ds: ProgressDay[]) => ds.filter((d) => d.status !== 'missed').length;
  const carry = goals.map((g) => {
    const w1 = c.filter((d) => d.acts.some((a) => a.k === g.id && a.done)), w0 = c.filter((d) => d.acts.some((a) => a.k === g.id && !a.done));
    return { g, a: share(w1), of: w1.length, b: share(w0), bof: w0.length };
  }).filter((x) => x.of >= 3 && x.bof >= 3).map((x) => ({ ...x, gap: x.a / x.of - x.b / x.bof })).sort((x, y) => y.gap - x.gap)[0];
  const early = (d: ProgressDay) => d.acts.some((a) => !a.must && a.done && a.at != null && a.at < 9);
  const e1 = c.filter(early), e0 = c.filter((d) => !early(d));
  const areas = (Object.keys(AREA) as Area[]).map((a) => {
    const g = goals.filter((x) => x.area === a), all = [...g, ...(a === 'faith' ? r.prayers.map(rate) : [])];
    const n = all.reduce((s, x) => s + x.n, 0), of = all.reduce((s, x) => s + x.of, 0);
    return { a, v: of ? Math.round(n / of * 100) : null, n, of };
  }).filter((x) => x.v !== null).sort((a, b) => b.v! - a.v!);
  const pages = r.quran.reduce((a, b) => a + b, 0);
  const lowGood = lowest && top && lowest.v < top.v - 5 && lowest.miss >= 2 && lowest.miss >= missPct.length / 3 ? lowest : null;
  return {
    c, on, miss, perfect, best, week, rated, top, low: lowGood,
    good: half(on), hard: half(miss), goals, slip,
    carry: carry && carry.gap > .2 ? carry : null,
    early: e1.length >= 3 && e0.length >= 3 && share(e1) / e1.length - share(e0) / e0.length > .2
      ? { a: share(e1), of: e1.length, b: share(e0), bof: e0.length } : null,
    areas, pages, qdays: r.quran.filter(Boolean).length,
    sal: r.prayers.map((k) => ({ k, ...rate(k) })),
    share: Math.round(on.length / (c.length || 1) * 100),
    mean: Math.round(avg(cPct.map((d) => d.pct ?? 0))),
    heavy: on.length < c.length / 2,
  };
}
export type Findings = ReturnType<typeof findings>;

const AREA: Record<Area, string> = { faith: 'Faith', health: 'Health', learning: 'Learning', work: 'Work' };

/** The month's names, worked out on the phone from the dates the function sends. */
export function monthWords(r: MyProgressRows) {
  const at = (iso: string, add = 0) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + add); return d; };
  const name = (d: Date, style: 'long' | 'short' = 'long') => d.toLocaleString('en-GB', { month: style, timeZone: 'UTC' });
  const first = at(r.month);
  return {
    month: name(first), year: first.getUTCFullYear(), prev: name(at(r.month, -1)), next: name(at(r.month, 1)),
    firstWd: (first.getUTCDay() + 6) % 7, length: new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate(),
    joined: name(at(r.joined)), short: (iso: string) => name(at(iso)).slice(0, 3), long: (iso: string) => name(at(iso)),
  };
}
