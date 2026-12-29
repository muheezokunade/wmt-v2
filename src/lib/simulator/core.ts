import { dayKey } from '../dayKey';

/**
 * GOAL-SIM (Muheez, 28 Dec; Reviewer #830 c790 and 00:02; brief docs/design/goal-simulator/brief.md): the simulator's core.
 * Plain functions: no network, no database, no clock of its own. Today is passed in. It knows nothing about any subject
 * (the Qur'an, money, books): extensions add that, and the core never imports one.
 *
 * Dates are plain days, 'YYYY-MM-DD' (from dayKey in the member's own zone), worked with as UTC noon so no clock change
 * moves them. Sums keep full precision; rounding is only for what's shown.
 */

/** When an action happens. `daily`, `weekdays` (Mon–Fri) and `days` (0 = Sunday) are what a WMT action can be. */
export type SimSchedule =
  | { kind: 'daily' }
  | { kind: 'weekdays' }
  | { kind: 'days'; days: readonly number[] }
  /** Simulation only: N times a week on no fixed days. An action can't be saved like this. */
  | { kind: 'perWeek'; times: number };

/**
 * How far ahead. A number of days is exactly that many. A calendar period follows the calendar from the start: months and
 * years by their real lengths. `quarter` is the rest of the calendar quarter the start falls in (Jan–Mar, Apr–Jun, …), so a
 * start mid-month counts only the days left; "three months" is `{ unit: 'month', count: 3 }`.
 */
export type SimPeriod =
  | { kind: 'days'; count: number }
  | { kind: 'until'; date: string }
  | { kind: 'calendar'; unit: 'week' | 'month' | 'year'; count: number }
  | { kind: 'quarter' };

/** A span of days on which nothing is due (a pause, leave). Both ends included. */
export type SimSpan = { from: string; to: string };

export type SimPlan = {
  /** How much each time, in the plan's unit. May be a fraction (half a page). */
  amount: number;
  schedule: SimSchedule;
  /** The first day that can count. */
  start: string;
  period: SimPeriod;
  /** Days on which nothing is due. */
  pauses?: readonly SimSpan[];
  /** What's already done, in the same unit. Added once, never counted again. */
  done?: number;
};

export type SimResult = {
  /** The last day counted. */
  end: string;
  /** Days in the period, start and end included. */
  days: number;
  /** Times it falls due: whole days, or a fraction for N times a week. */
  opportunities: number;
  /** What the period adds at this rate of keeping it. */
  added: number;
  /** What's already done plus what the period adds. */
  total: number;
  /** The same if every one is kept. */
  addedIfAll: number;
  totalIfAll: number;
};

const DAY = 86_400_000;

function toTime(day: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new RangeError(`not a day: ${day}`);
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const t = Date.UTC(y, m - 1, d, 12);
  if (new Date(t).getUTCDate() !== d) throw new RangeError(`not a day: ${day}`);
  return t;
}

function toDay(t: number): string {
  return new Date(t).toISOString().slice(0, 10);
}

export function addDays(day: string, n: number): string {
  return toDay(toTime(day) + n * DAY);
}

/** Days from `a` to `b`, both included (1 when they're the same day). */
export function daysBetween(a: string, b: string): number {
  return Math.round((toTime(b) - toTime(a)) / DAY) + 1;
}

/** A day `n` calendar months on, kept within that month: 31 January + 1 month is 28 (or 29) February. */
export function addMonths(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const first = new Date(Date.UTC(y, m - 1 + n, 1, 12));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0, 12)).getUTCDate();
  return toDay(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(d, last), 12));
}

/**
 * GOAL-SIM (Claude 4's read, 4): the same day of the month n months on, or, when that month hasn't that day, the 1st of the
 * month after it. A calendar period ends the day before, so 31 Jan + 1 month ends 28 Feb and 31 Mar + 1 month ends 30 Apr,
 * and a start a day later never ends a day earlier.
 */
export function sameDayMonthsOn(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const first = new Date(Date.UTC(y, m - 1 + n, 1, 12));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0, 12)).getUTCDate();
  return d <= last ? toDay(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), d, 12)) : toDay(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 1, 12));
}

/** The last day a period covers, from `start`. */
export function periodEnd(start: string, period: SimPeriod): string {
  toTime(start);
  switch (period.kind) {
    case 'days':
      return addDays(start, Math.max(1, Math.floor(period.count)) - 1);
    case 'until':
      return period.date;
    case 'calendar':
      if (period.unit === 'week') return addDays(start, 7 * period.count - 1);
      return addDays(sameDayMonthsOn(start, period.unit === 'year' ? 12 * period.count : period.count), -1);
    case 'quarter': {
      const [y, m] = start.split('-').map(Number) as [number, number];
      const lastMonth = Math.floor((m - 1) / 3) * 3 + 3;
      return toDay(Date.UTC(y, lastMonth, 0, 12));
    }
  }
}

function weekday(day: string): number {
  return new Date(toTime(day)).getUTCDay();
}

/** Whether a fixed schedule falls on a weekday (0 = Sunday). N times a week has no fixed days. */
function fallsOn(schedule: Exclude<SimSchedule, { kind: 'perWeek' }>, dow: number): boolean {
  if (schedule.kind === 'daily') return true;
  if (schedule.kind === 'weekdays') return dow >= 1 && dow <= 5;
  return schedule.days.includes(dow);
}

/** Days in [from, to] on a given weekday, without walking them. */
function countWeekday(from: string, to: string, dow: number): number {
  const n = daysBetween(from, to);
  if (n <= 0) return 0;
  const first = (dow - weekday(from) + 7) % 7;
  return first >= n ? 0 : Math.floor((n - 1 - first) / 7) + 1;
}

/** Paused days inside [from, to], each counted once even where pauses overlap. */
function pausedDays(from: string, to: string, pauses: readonly SimSpan[], keep: (day: string) => boolean): number {
  const seen = new Set<string>();
  for (const p of pauses) {
    const a = p.from > from ? p.from : from;
    const b = p.to < to ? p.to : to;
    if (a > b) continue;
    for (let t = toTime(a), end = toTime(b); t <= end; t += DAY) {
      const day = toDay(t);
      if (keep(day)) seen.add(day);
    }
  }
  return seen.size;
}

/**
 * The times something falls due in [from, to], both included, less paused days. For a fixed schedule it's whole days.
 * For N times a week it's N for every 7 days that aren't paused, so 4 a week over exactly 52 weeks is 208, and a part week
 * counts its share.
 */
export function opportunities(schedule: SimSchedule, from: string, to: string, pauses: readonly SimSpan[] = []): number {
  if (daysBetween(from, to) <= 0) return 0;
  if (schedule.kind === 'perWeek') {
    const open = daysBetween(from, to) - pausedDays(from, to, pauses, () => true);
    return (open * Math.max(0, schedule.times)) / 7;
  }
  let due = 0;
  for (let dow = 0; dow < 7; dow++) if (fallsOn(schedule, dow)) due += countWeekday(from, to, dow);
  return due - pausedDays(from, to, pauses, (day) => fallsOn(schedule, weekday(day)));
}

/** 0 to 1. Anything outside is held to it, and a missing number counts as 0. */
export function keepRate(keep: number): number {
  return Number.isFinite(keep) ? Math.min(1, Math.max(0, keep)) : 0;
}

/** What a plan adds over its period at a rate of keeping it (0 to 1), and the same if every one is kept. */
export function project(plan: SimPlan, keep: number): SimResult {
  const end = periodEnd(plan.start, plan.period);
  const days = Math.max(0, daysBetween(plan.start, end));
  const due = opportunities(plan.schedule, plan.start, end, plan.pauses);
  const amount = Math.max(0, plan.amount);
  const done = Math.max(0, plan.done ?? 0);
  const addedIfAll = amount * due;
  const added = addedIfAll * keepRate(keep);
  return { end, days, opportunities: due, added, total: done + added, addedIfAll, totalIfAll: done + addedIfAll };
}

/**
 * The day a target is expected to be reached, keeping a plan at a rate, looking no further than `limitDays` (ten years by
 * default). The start day if it's already reached; null if it can't be (nothing kept, nothing each time) or not in time.
 */
export function finishDate(plan: Omit<SimPlan, 'period'>, keep: number, target: number, limitDays = 3653): string | null {
  const remaining = target - Math.max(0, plan.done ?? 0);
  if (remaining <= 0) return plan.start;
  const each = Math.max(0, plan.amount) * keepRate(keep);
  if (each <= 0) return null;
  const needed = remaining / each;
  const last = addDays(plan.start, limitDays - 1);
  if (opportunities(plan.schedule, plan.start, last, plan.pauses) < needed - 1e-9) return null;
  // The first day by which enough have fallen due: halve the span until it's one day.
  let lo = 1;
  let hi = limitDays;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (opportunities(plan.schedule, plan.start, addDays(plan.start, mid - 1), plan.pauses) >= needed - 1e-9) hi = mid;
    else lo = mid + 1;
  }
  return addDays(plan.start, lo - 1);
}

export type Required = {
  /** Exactly how much each time it falls due. */
  exact: number;
  /** That rounded up to `step` (1 by default), so it's enough. */
  rounded: number;
  opportunities: number;
};

/**
 * Working back: how much each time to reach a target over a period at a rate of keeping it. Null when it can't be done
 * that way (nothing kept, or no days left); 0 when it's already reached.
 */
export function requiredFor(
  target: number,
  plan: Omit<SimPlan, 'amount'>,
  keep: number,
  step = 1,
): Required | null {
  const end = periodEnd(plan.start, plan.period);
  const due = opportunities(plan.schedule, plan.start, end, plan.pauses);
  const remaining = target - Math.max(0, plan.done ?? 0);
  if (remaining <= 0) return { exact: 0, rounded: 0, opportunities: due };
  const rate = keepRate(keep);
  if (due <= 0 || rate <= 0) return null;
  const exact = remaining / (due * rate);
  // A hair under the step from floating point isn't a step more.
  const rounded = Math.ceil(exact / step - 1e-9) * step;
  return { exact, rounded, opportunities: due };
}

/** The member's today, by their own zone (DAY-KEY), for a plan's start. `now` is passed in: the core keeps no clock. */
export function todayFor(now: Date | number, timeZone: string | null | undefined): string {
  return dayKey(now, timeZone ?? 'Africa/Lagos');
}

/**
 * A pace from what's been logged by day (1b: pages read), as of `today`: the last `window` days' total divided by the
 * window, or by the days since the first record when that's fewer. A day with nothing logged counts as nothing, so the
 * pace never needs to know why a day was empty (Reviewer #830 01:02, point 2). Null until there are `minDays` days since
 * the first record: a few good days aren't a pace.
 */
export function paceFrom(
  records: ReadonlyArray<{ day: string; amount: number }>,
  today: string,
  { window = 30, minDays = 14 }: { window?: number; minDays?: number } = {},
): { perDay: number; days: number } | null {
  // Claude 4's read, 5: the window ends yesterday unless today already has a record, so a morning's 0 isn't counted.
  const end = records.some((r) => r.day === today) ? today : addDays(today, -1);
  const past = records.filter((r) => r.day <= end);
  if (!past.length) return null;
  const first = past.reduce((a, r) => (r.day < a ? r.day : a), past[0]!.day);
  const days = Math.min(window, daysBetween(first, end));
  if (days < minDays) return null;
  const from = addDays(end, -(days - 1));
  const sum = past.reduce((n, r) => (r.day >= from ? n + Math.max(0, r.amount) : n), 0);
  return { perDay: sum / days, days };
}
