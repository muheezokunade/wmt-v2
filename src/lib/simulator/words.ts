/**
 * GOAL-SIM: the simulator's sentences. The realistic number comes first and largest, then the number if every one is kept,
 * never the 100% number alone (Reviewer #830 c790, rule 2). "How often you keep it", never a score.
 */
import { shown } from './general';
import type { GoalProjection } from './goal';

/** 0.8 as "8 days in 10". Tenths only: the slider moves in tens. */
export function keepWords(keep: number): string {
  const tenths = Math.round(Math.min(1, Math.max(0, keep)) * 10);
  return tenths === 10 ? 'every day' : `${tenths} days in 10`;
}

/**
 *  The goal editor's one line, for a year kept at 80%: "About 876 pages in a year if you keep 8 days in 10. 1,095 if you
 * keep it every day." Null when there's nothing true to say (no action with an amount, no days, only prayers: #830 01:02,
 * point 4).
 */
/** "every day" for a daily action, "every time" for any other (Reviewer #830 06:10). */
export const everyWords = (daily: boolean) => (daily ? 'every day' : 'every time');

export function editorLine(p: GoalProjection | null, keep = 0.8, daily = true): string | null {
  if (!p || p.counted === 0 || !(p.totalIfAll > 0)) return null;
  const unit = p.unit.trim() || 'done';
  const all = p.totalIfAll;
  if (keep >= 1 || Math.abs(p.total - all) < 1e-9) return `About ${shown(all)} ${unit} in a year if you keep ${everyWords(daily)}.`;
  return `About ${shown(p.total)} ${unit} in a year if you keep ${keepWords(keep)}. ${shown(all)} if you keep ${everyWords(daily)}.`;
}

/** GOAL-SIM (Reviewer 13:44): until pauses are counted, the screens say so, in these words. */
export const PAUSES_NOTE = 'Pauses and excused days aren’t counted here.';
