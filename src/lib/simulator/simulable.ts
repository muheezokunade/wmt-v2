/**
 * GOAL-SIM: what may be simulated, and what may be saved back. The five prayers are never simulated (Reviewer #830 c790,
 * rule 1): not the built-in actions, and not an action that is one of them, by its title (isPrayerTitle).
 */

/** An action as the simulator sees it. `builtin` is the built-in prayer's name, when it is one. */
export type SimAction = { title: string; builtin?: string | null };

/**
 * GOAL-SIM (Claude 4's read, 2; Reviewer 13:44: "a prayer must never look like an amount to raise or lower"): an action of the
 * member's own that is one of the five prayers, however it's worded. The coach has no shared list of prayer titles on main
 * to take, so this is the simulator's own, and it errs on the safe side: a prayer's name is enough, unless it only says when
 * something else is done ("Read 2 pages after Fajr"). "The five prayers" and praying them on time count too.
 */
const PRAYER_NAME = /\b(?:fajr|fajar|subh|subuh|dhuhr|duhr|zuhr|zuhur|dhuhur|zohr|zohar|jumu['’]?ah|jumm?ah?|jumuah|asr|asar|maghrib|magrib|isha|isha['’]?a|ishai)\b/gi;
const WHEN = /\b(?:after|before|following|until|till|by|at|around|from|since|between|near|close to)\s*$/i;
const FIVE = /\b(?:five|5)\s+(?:daily\s+)?(?:prayers?|salah|salat|solat|solah|swalat)\b|\b(?:pray|prayers?|salah|salat|solat|solah)\b[^.]{0,20}\bon time\b|\bobligatory prayers?\b|\bfard\b/i;

export function isPrayerTitle(title: string): boolean {
  if (FIVE.test(title)) return true;
  for (const m of title.matchAll(PRAYER_NAME)) {
    if (!WHEN.test(title.slice(0, m.index))) return true;
  }
  return false;
}

export function simulable(action: SimAction, isPrayer: (title: string) => boolean = isPrayerTitle): boolean {
  return !action.builtin && !isPrayer(action.title);
}

/** An action's amount is saved as a whole number from 1 to 1,000 (`tasks.amount`). */
export const AMOUNT_MIN = 1;
export const AMOUNT_MAX = 1000;

/**
 * The nearest amount that can be saved, for "Apply to my goal". `exact` is false when it had to change (a half, or more
 * than 1,000), so the screen can say so plainly.
 */
export function savableAmount(amount: number): { amount: number; exact: boolean } {
  const near = Math.min(AMOUNT_MAX, Math.max(AMOUNT_MIN, Math.round(Number.isFinite(amount) ? amount : AMOUNT_MIN)));
  return { amount: near, exact: near === amount };
}

/**
 * What "Apply to my goal" leads to (Reviewer #830 01:02, point 1). A new goal or a new action saves as it does now.
 * Changing an action that's already running is a save only while the goal can be changed (the month-end window);
 * otherwise it's a request to an admin, and the simulator says so before they tap. The simulator itself writes nothing.
 */
export function applyLeadsTo(change: { existingAction: boolean; canChangeGoal: boolean }): 'save' | 'request' {
  return change.existingAction && !change.canChangeGoal ? 'request' : 'save';
}
