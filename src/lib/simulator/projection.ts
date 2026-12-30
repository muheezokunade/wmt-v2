/**
 * GOAL-SIM 2: what the engine says about one thing a member does, and the sums behind it. `Projection` is the engine's
 * OUTPUT TYPE: part 3 (history, the month review, the coach, sharing) stores, shows and explains only that.
 *
 * Plain data, safe as JSON. No network, no database, no clock: the member's day is passed in. Nothing in it says how many
 * days were left out of a pace, or why: a pace is one rate, held to the nearest twentieth below.
 */
import { addDays, keepRate, opportunities, project, type SimSchedule, type SimSpan } from './core';

/** Raised when a field changes its meaning, so a stored projection is never read as something else. */
export const PROJECTION_VERSION = 1;

/** What's being done. Two different ones are never added together, even in the same unit. */
export type SimActivity = 'general' | 'quran-reading' | 'quran-memorising' | 'quran-revising' | 'quran-listening' | 'quran-understanding';

/** One action that went into a projection, as it was on that day. */
export type Counted = {
  /** The action across its versions and months (`tasks.series_id`). '' for one not saved yet. */
  series: string;
  title: string;
  /** How much each time, in the projection's unit. */
  amount: number;
  schedule: SimSchedule;
};

export type Projection = {
  v: typeof PROJECTION_VERSION;
  /** One line's own name on a page: 'goal:<id>', 'action:<series>' or 'page-tracker'. A goal's id changes each month: to
   * find the same thing in another month use `sameThing`. */
  key: string;
  /** The goal, or null for the page tracker's own reading. */
  goal: { id: string; title: string; pillar: 'faith' | 'health' | 'learning' | 'work' } | null;
  activity: SimActivity;
  /** The unit as the member wrote it ('pages', '₦'), or 'times' for an action shown on its own. */
  unit: string;
  /** The member's day it was worked out on. */
  asOf: string;
  /** What they've logged from `from` to `asOf`, both included. Theirs, never "verified". */
  recorded: { amount: number; from: string };
  /** The last day it looks to. */
  date: string;
  /** What the days after `asOf` add, up to `date`. An estimate, not rounded. `recorded` isn't in it: see `totalOf`. */
  projected: number;
  /** The same if every one is kept. Null at a pace that's already an amount a day (the page tracker). */
  ifAll: number | null;
  /** 'own': their own pace, from what they've logged. 'plan': what they plan, kept at `rate`. */
  basis: 'own' | 'plan';
  /** How much of the plan is kept, 0 to 1. Null for the page tracker, where `perWeek` is already what they really do. */
  rate: number | null;
  /** How much a week if every one is kept (the page tracker: at their pace). It moves only when the plan does. */
  perWeek: number;
  /** What it counts. Empty for the page tracker. */
  counts: Counted[];
  /** True when it stopped at the most there is (new memorisation ends with the Mushaf). */
  capped: boolean;
};

/** Recorded and projected together. Each is in it once. */
export const totalOf = (p: Pick<Projection, 'recorded' | 'projected'>) => p.recorded.amount + p.projected;

/** Whether two projections, perhaps from different months, are about the same thing, so they may be compared. */
export function sameThing(a: Projection, b: Projection): boolean {
  if (a.activity !== b.activity || a.unit.trim().toLowerCase() !== b.unit.trim().toLowerCase()) return false;
  if (!a.goal || !b.goal) return !a.goal && !b.goal;
  return a.goal.id === b.goal.id || a.counts.some((x) => x.series !== '' && b.counts.some((y) => y.series === x.series));
}

/** What the engine works from: one thing they do, before a date or a rate is chosen. */
export type SimLine = Pick<Projection, 'key' | 'goal' | 'activity' | 'unit' | 'recorded'> & {
  counts: ReadonlyArray<Counted & { /** An action that starts later: its first day. */ starts?: string }>;
  /** Their own rate of keeping it, or null when there isn't enough to go by. */
  ownRate: number | null;
  /** Their own amount a day, where that is what's logged (the page tracker). Used in place of `counts`. */
  ownPerDay?: number;
  /** Booked pauses and days off still to come, for everything or for one action. */
  off?: readonly SimSpan[];
  offFor?: Readonly<Record<string, readonly SimSpan[]>>;
  /** The most the days ahead can add (what's left of the Mushaf to memorise). */
  most?: number;
};

/** How a line is kept: at their own pace (the plan at `otherwise` when there isn't one), or at a rate they choose. */
export type Keeping = { kind: 'own'; otherwise: number } | { kind: 'rate'; rate: number };

/** WMT's mark, and what a plan is kept at until they choose. */
export const MARK = 0.8;

/** Whether a line has a pace of its own. */
export const hasOwnPace = (line: Pick<SimLine, 'ownRate' | 'ownPerDay'>) => line.ownRate !== null || line.ownPerDay !== undefined;

function kept(line: SimLine, keeping: Keeping): { basis: 'own' | 'plan'; rate: number | null } {
  if (line.ownPerDay !== undefined) return { basis: 'own', rate: null };
  if (keeping.kind === 'own' && line.ownRate !== null) return { basis: 'own', rate: keepRate(line.ownRate) };
  return { basis: 'plan', rate: keepRate(keeping.kind === 'own' ? keeping.otherwise : keeping.rate) };
}

const A_WEEK = { from: '2027-01-04', to: '2027-01-10' };

/** What a line's days after `asOf` add up to `date` if every one is kept. */
function allBy(line: SimLine, asOf: string, date: string): number {
  const first = addDays(asOf, 1);
  let sum = 0;
  for (const c of line.counts) {
    const start = c.starts && c.starts > first ? c.starts : first;
    if (start > date) continue;
    const pauses = [...(line.off ?? []), ...(line.offFor?.[c.series] ?? [])];
    sum += project({ amount: c.amount, schedule: c.schedule, start, period: { kind: 'until', date }, pauses }, 1).addedIfAll;
  }
  return sum;
}

/** What the days after `asOf` add by `date`, before `most`. */
function addedBy(line: SimLine, rate: number | null, asOf: string, date: string): number {
  if (date <= asOf) return 0;
  return rate === null ? (line.ownPerDay ?? 0) * opportunities({ kind: 'daily' }, addDays(asOf, 1), date, line.off ?? []) : allBy(line, asOf, date) * rate;
}

/** One line, looked at from `asOf` to `date`. A date that has passed adds nothing. */
export function projectLine(line: SimLine, keeping: Keeping, asOf: string, date: string): Projection {
  const { basis, rate } = kept(line, keeping);
  const most = line.most ?? Infinity;
  const added = addedBy(line, rate, asOf, date);
  const all = rate === null || date <= asOf ? 0 : allBy(line, asOf, date);
  return {
    v: PROJECTION_VERSION,
    key: line.key,
    goal: line.goal,
    activity: line.activity,
    unit: line.unit,
    asOf,
    recorded: { ...line.recorded },
    date,
    projected: Math.min(added, most),
    ifAll: rate === null ? null : Math.min(all, most),
    basis,
    rate,
    perWeek: rate === null ? (line.ownPerDay ?? 0) * 7 : line.counts.reduce((n, c) => n + c.amount * opportunities(c.schedule, A_WEEK.from, A_WEEK.to), 0),
    counts: line.counts.map(({ series, title, amount, schedule }) => ({ series, title, amount, schedule })),
    capped: added > most,
  };
}

/**
 * The first day by which `recorded` and the days after `asOf` reach `target`, looking ten years ahead at most. `asOf` when
 * it's already reached; null when it isn't reached in that time.
 */
export function reachDate(line: SimLine, keeping: Keeping, asOf: string, target: number, limitDays = 3653): string | null {
  const need = target - line.recorded.amount;
  if (need <= 0) return asOf;
  if (need > (line.most ?? Infinity)) return null;
  const { rate } = kept(line, keeping);
  const enough = (days: number) => addedBy(line, rate, asOf, addDays(asOf, days)) >= need - 1e-9;
  if (!enough(limitDays)) return null;
  let lo = 1;
  let hi = limitDays;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (enough(mid)) hi = mid;
    else lo = mid + 1;
  }
  return addDays(asOf, lo);
}
