/**
 * GOAL-SIM: what may be simulated, and what may be saved back. The five prayers are never simulated (Reviewer #830 c790,
 * rule 1): not the built-in actions, and not an action that is only one of them. The title rule is the coach's own
 * `builtIn()` (workers/coach/src/check.ts), to be shared, not copied, once it's on main (asked on #830).
 */

/** An action as the simulator sees it. `builtin` is the built-in prayer's name, when it is one. */
export type SimAction = { title: string; builtin?: string | null };

export function simulable(action: SimAction, isPrayerTitle: (title: string) => boolean = () => false): boolean {
  return !action.builtin && !isPrayerTitle(action.title);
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
