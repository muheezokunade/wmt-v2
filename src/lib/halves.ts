import { AMOUNT_TOP, TARGET_TOP, type GoalDraft } from './goals';

/**
 * HALVES (asked in the group, 31 Dec: "I memorise like half a page"): a tick counts whole numbers only, so half a page is
 * one of a goal counted in half pages. This is the same goal said that way: twice the target, twice what every action
 * counts, "half pages". Nothing about it changes but the words, so the percentages stay what they were.
 */
export function inHalves(draft: GoalDraft, index: number, typed: number): GoalDraft | null {
  const unit = draft.target_unit.trim();
  if (!unit || /^half\b/i.test(unit)) return null;
  // "Pages" as "half pages", but "KM" stays "half KM".
  const target_unit = `half ${/^[A-Z][a-z]/.test(unit) ? unit[0]!.toLowerCase() + unit.slice(1) : unit}`;
  const target_value = draft.target_value * 2;
  const actions = draft.actions.map((a, i) => ({ ...a, amount: (i === index ? typed : a.amount ?? 1) * 2 }));
  if (target_unit.length > 40 || target_value > TARGET_TOP || actions.some((a) => a.amount > AMOUNT_TOP || !Number.isInteger(a.amount))) return null;
  return { ...draft, target_value, target_unit, actions };
}

/** What was typed when it's a number and a half ("0.5", ".5", "2.50"), or null. */
export const halfTyped = (text: string): number | null => (/^\d*\.50*$/.test(text.replaceAll(',', '')) ? Number(text.replaceAll(',', '')) : null);
