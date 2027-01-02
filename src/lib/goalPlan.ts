import { addDays } from './excused';
import type { Schedule } from './goals';

/**
 * GOAL-STEPS: the days each action of a goal falls on (docs/design/goal-steps/README.md). The database works out the same
 * dates and has the last word; these are for what the member sees while they plan. Days are "2027-01-04", and nothing here
 * reads a clock.
 */
export type Planned = {
  key: string;
  schedule: Schedule;
  days: number[] | null; // 0 is Sunday
  /** For how many of its days; null, all month. */
  run: number | null;
  /** The action it follows; null, it starts on the plan's first day. */
  after: string | null;
  /** A saved action that has started: its first day, and how many of its days have gone. It keeps both. */
  began?: { day: string; gone: number } | null;
};
/** The first day an action can start, and the month's last day. */
export type Span = { first: string; end: string };
export type PlanDay = {
  days: string[];
  /** How many there are. For one that has started, the days gone are counted as they were then. */
  count: number;
  /** The month ends before it has done all its days. */
  short: boolean;
};

export const weekdayOf = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();
const falls = (a: Pick<Planned, 'schedule' | 'days'>, day: string) => {
  const at = weekdayOf(day);
  return a.schedule === 'daily' || (a.schedule === 'weekdays' ? at > 0 && at < 6 : (a.days ?? []).includes(at));
};

/** The days it falls on from one day to another, and no more than `most`. */
export function daysFrom(a: Pick<Planned, 'schedule' | 'days'>, from: string, to: string, most = Infinity): string[] {
  const days: string[] = [];
  for (let day = from; day <= to && days.length < most; day = addDays(day, 1)) if (falls(a, day)) days.push(day);
  return days;
}

/**
 * What follows an action starts on its own first day after that one's last day. Nothing can follow one that runs all
 * month, or that the month cuts short.
 */
export function planDays(actions: Planned[], { first, end }: Span): Map<string, PlanDay> {
  const byKey = new Map(actions.map((a) => [a.key, a]));
  const done = new Map<string, PlanDay>();
  const none: PlanDay = { days: [], count: 0, short: true };
  const work = (a: Planned, above: string[]): PlanDay => {
    const known = done.get(a.key);
    if (known) return known;
    if (above.includes(a.key)) return none; // after itself
    const most = a.run ?? Infinity;
    if (a.began) {
      const { day, gone } = a.began;
      if (gone >= most) return { days: daysFrom(a, day, end, gone), count: gone, short: false };
      const left = daysFrom(a, first, end, most - gone);
      return { days: [...daysFrom(a, day, addDays(first, -1), gone), ...left], count: gone + left.length, short: a.run !== null && gone + left.length < most };
    }
    let from = first;
    const before = a.after === null ? undefined : byKey.get(a.after);
    if (before) {
      const ends = work(before, [...above, a.key]);
      const last = ends.days.at(-1);
      if (before.run === null || ends.short || !last) return none;
      if (last >= from) from = addDays(last, 1);
    }
    const days = daysFrom(a, from, end, most);
    return { days, count: days.length, short: !days.length || (a.run !== null && days.length < most) };
  };
  for (const a of actions) done.set(a.key, work(a, []));
  return done;
}

/** "I've done all my actions": every tick in the plan. */
export const plannedTicks = (plan: Map<string, PlanDay>) => [...plan.values()].reduce((n, p) => n + p.count, 0);

/** The actions this one can follow: they end, and don't themselves wait for it. */
export function canFollow<T extends Planned>(actions: T[], key: string): T[] {
  const byKey = new Map(actions.map((a) => [a.key, a]));
  const waitsFor = (a: T): boolean => {
    for (let at: T | undefined = a, seen = 0; at && seen <= actions.length; at = at.after === null ? undefined : byKey.get(at.after), seen += 1) if (at.key === key) return true;
    return false;
  };
  return actions.filter((a) => a.run !== null && !waitsFor(a));
}

/** With this action gone, what followed it follows what it followed. */
export const withoutAction = <T extends Planned>(actions: T[], key: string): T[] => passOn(actions, key).filter((a) => a.key !== key);

/** One action changed. All month now, it has no last day, so what followed it follows what it follows. */
export function withAction<T extends Planned>(actions: T[], action: T): T[] {
  const next = actions.some((a) => a.key === action.key) ? actions.map((a) => (a.key === action.key ? action : a)) : [...actions, action];
  return action.run === null ? passOn(next, action.key) : next;
}
const passOn = <T extends Planned>(actions: T[], key: string): T[] => {
  const to = actions.find((a) => a.key === key)?.after ?? null;
  return actions.map((a) => (a.after === key ? { ...a, after: to } : a));
};

/** Days next to each other, as one bar on the plan. */
export function stretches(days: string[]): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  for (const day of days) {
    const last = out.at(-1);
    if (last && addDays(last[1], 1) === day) last[1] = day;
    else out.push([day, day]);
  }
  return out;
}
/** How many days apart: 0 for the same day. */
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);
