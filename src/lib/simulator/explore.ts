/**
 * GOAL-SIM 2: comparing, working back from a target, and the dates on the way. Pure, on the core's sums. Nothing here says
 * "behind", promises a date, or puts 80% above someone who already keeps more than that.
 */
import { addDays, daysBetween, finishDate, keepRate, opportunities, requiredFor, type SimSchedule, type SimSpan } from './core';
import { MARK, reachDate, type Keeping, type SimLine } from './projection';
import { unitKind, type UnitKind } from './general';

/** One way of keeping it: their own pace, or a rate. */
export type Way = { id: 'own' | 'mark' | 'all'; rate: number };

/**
 * The ways worth setting side by side. With their own pace: that, then WMT's mark only when it's a step up, then every
 * time. Without one: the mark and every time.
 */
export function waysToKeep(own: number | null): Way[] {
  const ways: Way[] = own === null ? [] : [{ id: 'own', rate: keepRate(own) }];
  if (own === null || own < MARK) ways.push({ id: 'mark', rate: MARK });
  if (own === null || own < 1) ways.push({ id: 'all', rate: 1 });
  return ways;
}

/** What an amount is rounded up to, so it's something they can do: 17.1 pages is 18, 17 minutes is 20, ₦1,137 is ₦1,150. */
export function stepFor(unit: string, amount: number): number {
  const kind: UnitKind = unitKind(unit);
  if (kind === 'minutes') return amount > 5 ? 5 : 1;
  if (kind === 'money') return amount > 5000 ? 500 : amount > 200 ? 50 : 10;
  return amount > 1000 ? 100 : amount > 200 ? 10 : 1;
}
export const doable = (unit: string, amount: number) => Math.ceil(amount / stepFor(unit, amount) - 1e-9) * stepFor(unit, amount);

/** Days a week, as fixed days: what an action can be saved with. They can change which. */
export function daysForTimes(times: number): SimSchedule & { kind: 'daily' | 'weekdays' | 'days' } {
  const n = Math.min(7, Math.max(1, Math.round(times)));
  if (n === 7) return { kind: 'daily' };
  if (n === 5) return { kind: 'weekdays' };
  return { kind: 'days', days: [[], [1], [1, 4], [1, 3, 5], [1, 2, 4, 5], [], [1, 2, 3, 4, 5, 6]][n]! };
}

export type Choice = { amount: number; schedule: SimSchedule };

/** The same thing done differently: a little less each day, or more on fewer days. Never the way it is now, never more than three. */
export function otherWays(now: Choice, unit: string): Choice[] {
  const a = now.amount;
  if (!(a > 0)) return [];
  const less = Math.max(1, Math.floor(a / 2));
  const same = (x: Choice, y: Choice) => x.amount === y.amount && opportunities(x.schedule, '2027-01-04', '2027-01-10') === opportunities(y.schedule, '2027-01-04', '2027-01-10');
  const all: Choice[] = [
    { amount: less, schedule: { kind: 'daily' } },
    { amount: a, schedule: { kind: 'daily' } },
    { amount: a, schedule: { kind: 'weekdays' } },
    { amount: doable(unit, a * 2), schedule: { kind: 'perWeek', times: 3 } },
  ];
  return all.filter((c, i) => !same(c, now) && all.findIndex((d) => same(c, d)) === i).slice(0, 3);
}

// Working back ----------------------------------------------------------------------------

export type Target = {
  /** The whole of it, in the unit: 5,000 pages for 20 books. */
  target: number;
  /** Already done toward it. */
  done: number;
  unit: string;
  /** The first day that can count, and the last. */
  from: string;
  to: string;
  schedule: SimSchedule;
  rate: number;
  /** Booked pauses and days off still to come. */
  off?: readonly SimSpan[];
  /** The most they'd do each time, if they said. */
  most?: number | null;
};

export type WorkedBack =
  | { state: 'reached' }
  /** No days left to do it in, none chosen, or nothing kept: no amount would do it. */
  | { state: 'no-days' | 'nothing-kept' }
  | { state: 'needs'; exact: number; amount: number; times: number; tooMuch: boolean; instead: Instead[] };

/** Something that would do instead, when it's more each time than they'd do. */
export type Instead =
  | { kind: 'later'; date: string; amount: number }
  | { kind: 'oftener'; schedule: SimSchedule; amount: number }
  | { kind: 'smaller'; target: number; amount: number };

export function workBack(t: Target): WorkedBack {
  if (t.target - Math.max(0, t.done) <= 0) return { state: 'reached' };
  if (daysBetween(t.from, t.to) <= 0) return { state: 'no-days' };
  if (keepRate(t.rate) <= 0) return { state: 'nothing-kept' };
  const plan = { schedule: t.schedule, start: t.from, period: { kind: 'until', date: t.to }, done: t.done, pauses: t.off ?? [] } as const;
  const need = requiredFor(t.target, plan, t.rate);
  if (!need) return { state: 'no-days' };
  const amount = doable(t.unit, need.exact);
  const most = t.most && t.most > 0 ? t.most : null;
  const tooMuch = most !== null && amount > most;
  const instead: Instead[] = [];
  if (most !== null && tooMuch) {
    const date = finishDate({ amount: most, schedule: t.schedule, start: t.from, done: t.done, pauses: t.off ?? [] }, t.rate, t.target);
    if (date) instead.push({ kind: 'later', date, amount: most });
    if (t.schedule.kind !== 'daily') {
      const daily = requiredFor(t.target, { ...plan, schedule: { kind: 'daily' } }, t.rate);
      if (daily && doable(t.unit, daily.exact) <= most) instead.push({ kind: 'oftener', schedule: { kind: 'daily' }, amount: doable(t.unit, daily.exact) });
    }
    const reach = Math.floor(t.done + most * need.opportunities * keepRate(t.rate) + 1e-9);
    if (reach > t.done) instead.push({ kind: 'smaller', target: reach, amount: most });
  }
  return { state: 'needs', exact: need.exact, amount, times: need.opportunities, tooMuch, instead };
}

// On the way ------------------------------------------------------------------------------

export type Milestone = { at: number; date: string; /** A part of a target: 25, 50, 75 or 100. */ part?: 25 | 50 | 75 | 100 };

const MARKS: Record<UnitKind, readonly number[]> = {
  pages: [100, 250, 500, 1000, 2500, 5000, 10_000],
  minutes: [600, 1500, 3000, 6000, 12_000, 30_000, 60_000],
  hours: [10, 25, 50, 100, 250, 500, 1000],
  money: [10_000, 50_000, 100_000, 250_000, 500_000, 1_000_000, 5_000_000, 10_000_000],
  sessions: [10, 25, 50, 100, 250, 500, 1000],
  count: [10, 25, 50, 100, 250, 500, 1000, 10_000, 100_000, 1_000_000],
};

/** The next few round totals ahead, up to `until`; or the quarters of a target. Only those not reached yet. */
export function milestones(line: SimLine, keeping: Keeping, asOf: string, until: string, opts: { target?: number; count?: number } = {}): Milestone[] {
  const marks: Array<{ at: number; part?: Milestone['part'] }> = opts.target
    ? ([25, 50, 75, 100] as const).map((part) => ({ at: (opts.target! * part) / 100, part }))
    : MARKS[unitKind(line.unit)].map((at) => ({ at }));
  const found: Milestone[] = [];
  for (const m of marks) {
    if (m.at <= line.recorded.amount) continue;
    const date = reachDate(line, keeping, asOf, m.at);
    if (!date || date > until) break;
    found.push({ ...m, date });
    if (found.length === (opts.count ?? 4)) break;
  }
  return found;
}

/** The weekly time of the lines whose unit is a time, in minutes. Null when none is: it's never guessed from anything else. */
export function weeklyMinutes(lines: ReadonlyArray<{ unit: string; perWeek: number }>): { minutes: number; of: number } | null {
  const timed = lines.filter((l) => ['minutes', 'hours'].includes(unitKind(l.unit)));
  if (!timed.length) return null;
  return { minutes: timed.reduce((n, l) => n + l.perWeek * (unitKind(l.unit) === 'hours' ? 60 : 1), 0), of: timed.length };
}

/** The day they'll have turned an age, near enough: the same day, that many years on. Null when it isn't ahead, or is over ten years. */
export function dayAtAge(today: string, age: number, then: number): string | null {
  const years = Math.round(then) - Math.round(age);
  if (!(years >= 1 && years <= 10) || !(age > 0)) return null;
  const day = `${Number(today.slice(0, 4)) + years}${today.slice(4)}`;
  return day.endsWith('02-29') && new Date(`${day}T12:00:00Z`).getUTCDate() !== 29 ? addDays(`${day.slice(0, 4)}-02-28`, 0) : day;
}
