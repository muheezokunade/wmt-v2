/**
 * GOAL-SIM 2: a member's own rate of keeping one goal, from what they've logged. Pure: the reader (src/lib/goalSimRecord.ts)
 * hands it the days that count and the ticks.
 *
 * Paused days, days off and every other day that didn't count for an action are taken out before this is called, all in the
 * same way and without a reason. The rate that comes out is held to the nearest twentieth below, so it promises no more
 * than they did, and no count of days ever leaves this file.
 */
import { addDays, daysBetween, type SimSchedule } from './core';

/** One version of an action, for the days it ran. */
export type ActionVersion = { series: string; amount: number; schedule: Exclude<SimSchedule, { kind: 'perWeek' }>; from: string; to: string | null };

/** Fewer days than this since they began isn't a pace (Reviewer 30 Dec; quran-assessment.md, section 12). */
export const PACE_DAYS = 14;
/** And fewer times than this isn't one either: an action once a week needs four of them. */
export const PACE_TIMES = 4;
/** The last 30 days, as the reading pace has it; the last 90 when an action comes round too seldom for that. */
export const PACE_WINDOWS = [30, 90] as const;

export const falls = (s: ActionVersion['schedule'], day: string): boolean => {
  const dow = new Date(`${day}T12:00:00Z`).getUTCDay();
  return s.kind === 'daily' || (s.kind === 'weekdays' ? dow >= 1 && dow <= 5 : s.days.includes(dow));
};

/** 0.83 as 0.8, 0.79 as 0.75: down, never up. Something kept is never 0. */
export function heldRate(rate: number): number {
  if (!(rate > 0)) return 0;
  return Math.max(1, Math.floor(Math.min(1, rate) * 20 + 1e-9)) / 20;
}

/**
 * How much of a goal's due amount they did. `days` are the days that count, before `today`; `counts(series, day)` is false
 * where the action itself was set aside. `ticks` holds 'series day'. Null when there isn't enough to go by yet, or nothing
 * was done in that time (then it's their plan that's shown, never a nought).
 */
export function ownRate(input: {
  versions: readonly ActionVersion[];
  days: readonly string[];
  counts: (series: string, day: string) => boolean;
  ticks: ReadonlySet<string>;
  today: string;
}): number | null {
  const past = [...new Set(input.days)].filter((d) => d < input.today).sort();
  const due: Array<{ day: string; amount: number; done: boolean }> = [];
  for (const day of past) {
    // An action counts once a day, by the newest version that ran that day.
    const today = new Map<string, ActionVersion>();
    for (const v of input.versions) {
      if (v.from > day || (v.to !== null && v.to < day) || !falls(v.schedule, day)) continue;
      const seen = today.get(v.series);
      if (!seen || v.from >= seen.from) today.set(v.series, v);
    }
    for (const v of today.values()) {
      if (input.counts(v.series, day)) due.push({ day, amount: v.amount, done: input.ticks.has(`${v.series} ${day}`) });
    }
  }
  const began = input.versions.reduce((a, v) => (a === '' || v.from < a ? v.from : a), '');
  if (began === '' || daysBetween(began, input.today) - 1 < PACE_DAYS) return null;
  for (const window of PACE_WINDOWS) {
    const lately = due.filter((d) => daysBetween(d.day, input.today) - 1 <= window);
    if (lately.length < PACE_TIMES) continue;
    const all = lately.reduce((n, d) => n + d.amount, 0);
    const did = lately.reduce((n, d) => (d.done ? n + d.amount : n), 0);
    return all > 0 && did > 0 ? heldRate(did / all) : null;
  }
  return null;
}

/**
 * GOAL-SIM 2: the page tracker's own pace, pages a day. A day with nothing logged counts as nothing, unless it's a day that
 * didn't count: that one is left out, whatever the reason, so a stretch of them never reads as slowing down. A day with
 * pages on it is always in. The same 14 days as everywhere, looking back 30 days, or 90 when too few of those count. With no
 * days left out it's paceFrom's own answer. Null before there's enough, and never a nought.
 */
export function trackerPace(records: ReadonlyArray<{ day: string; pages: number }>, first: string | null, today: string, leftOut: (day: string) => boolean): number | null {
  if (!first) return null;
  const pages = new Map<string, number>();
  for (const r of records) pages.set(r.day, (pages.get(r.day) ?? 0) + Math.max(0, r.pages));
  const end = pages.has(today) ? today : addDays(today, -1);
  for (const window of PACE_WINDOWS) {
    let sum = 0;
    let n = 0;
    for (let i = 0; i < window; i++) {
      const day = addDays(end, -i);
      if (day < first) break;
      const read = pages.get(day) ?? 0;
      if (read === 0 && leftOut(day)) continue;
      sum += read;
      n++;
    }
    if (n >= PACE_DAYS) return sum > 0 ? sum / n : null;
  }
  return null;
}
