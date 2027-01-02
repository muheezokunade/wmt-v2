import { AMOUNT_TOP, TARGET_TOP, type GoalDraft } from './goals';
import { aboutPrayer } from './shareCards';

/**
 * HALVES (asked in the group, 31 Dec: "I memorise like half a page"): a tick counts whole numbers only, so half a page is
 * one of a goal counted in half pages. This is the same goal said that way: twice the target, twice what every action
 * counts, "half pages". Nothing about it changes but the words, so the percentages stay what they were.
 */
export function inHalves(draft: GoalDraft, index: number, typed: number): GoalDraft | null {
  const target_unit = halfUnit(draft.target_unit);
  const target_value = draft.target_value * 2;
  const actions = draft.actions.map((a, i) => ({ ...a, amount: (i === index ? typed : a.amount ?? 1) * 2 }));
  if (!target_unit || target_unit.length > 40 || target_value > TARGET_TOP || actions.some((a) => a.amount > AMOUNT_TOP || !Number.isInteger(a.amount))) return null;
  return { ...draft, target_value, target_unit, actions };
}

/** "Pages" as "half pages"; more than one word stays as they typed it. Null for nothing, a half already, and prayers: there's no half of one. */
function halfUnit(typed: string): string | null {
  const unit = typed.trim();
  if (!unit || /^half\b/i.test(unit) || aboutPrayer({ title: '', target_unit: unit })) return null;
  return `half ${/^[A-Z][a-z]+$/.test(unit) ? unit.toLowerCase() : unit}`;
}

/**
 * The goal locked at noon on the 1st with its switch to halves never saved, so it's still counted in whole ones. What a new
 * action counts goes back with it: 2 half pages are 1 page, and 1 half page is nothing yet, so its box asks again.
 */
export const backToWhole = (amount: number | undefined, unit: string, saved: string): number | undefined =>
  unit !== saved && unit === halfUnit(saved) ? (Number.isInteger((amount ?? 1) / 2) ? (amount ?? 1) / 2 : 0) : amount;

/** What was typed when it's a number and a half ("0.5", ".5", "2.50"), or null. */
export const halfTyped = (text: string): number | null => (/^\d*\.50*$/.test(text.replaceAll(',', '')) ? Number(text.replaceAll(',', '')) : null);
