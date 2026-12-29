import type { Goal, GoalDraft } from './goals';

/**
 * KEEP-GOAL (Reviewer, #27, 23 Dec): what someone typed on Add or Edit goal and hasn't saved, so leaving the page never
 * loses it. On this phone only, each member's and each group's apart. It goes when the goal is saved or dropped, when they
 * start again, and when they sign out.
 */
type Kept = { draft: GoalDraft; /** Edit goal: the goal as it was saved then. Changed since, the draft is let go. */ from?: string };
const KEPT = 'wmt.goal-drafts.v1';

/** Also used by lib/welcomeDraft.ts, so signing out clears both at once. */
export function readKept(): Record<string, unknown> {
  try {
    const all: unknown = JSON.parse(window.localStorage.getItem(KEPT) ?? 'null');
    return all && typeof all === 'object' && !Array.isArray(all) ? all as Record<string, unknown> : {};
  } catch {
    return {};
  }
}
export function writeKept(all: Record<string, unknown>): void {
  try {
    if (Object.keys(all).length) window.localStorage.setItem(KEPT, JSON.stringify(all));
    else window.localStorage.removeItem(KEPT);
  } catch {
    // Storage blocked or full: the page works as before, without a copy.
  }
}

/** A goal being edited has its id. A new one is "new", or "new:walk" when it began from an example: each keeps its own. */
export const goalDraftKey = (userId: string, spaceId: string, page: string) => `${userId}|${spaceId}|${page}`;

/** Without the parts nobody typed: the pillar alone, or the month, isn't something to keep. */
const typed = ({ title, why, target_value, target_unit, actions }: GoalDraft) => JSON.stringify([title, why ?? '', target_value, target_unit, actions]);
export const sameGoal = (a: GoalDraft, b: GoalDraft) => typed(a) === typed(b);

const read = () => readKept() as Record<string, Kept>;
const write = writeKept;

/** Without what a later version added to the row: a draft kept before an update is still theirs after it. */
const asSaved = (goal: Goal) => JSON.stringify({ ...goal, kept_from: undefined });

export function keepGoalDraft(key: string, draft: GoalDraft, from?: Goal): void {
  write({ ...read(), [key]: from ? { draft, from: asSaved(from) } : { draft } });
}
export function dropGoalDraft(key: string): void {
  const { [key]: gone, ...rest } = read();
  if (gone) write(rest);
}
/** What was kept for a new goal, for the month being added now: begun on the 31st and finished on the 1st, it's the new month's. */
export function keptNewGoal(key: string, month: string): GoalDraft | null {
  const kept = read()[key]?.draft;
  if (!kept || !Array.isArray(kept.actions)) return null;
  // OWN-IDS: for another month it's another goal, even if this one did reach us.
  return kept.month === month ? kept : { ...kept, month, new_id: undefined };
}
/** START-DAY: the month a kept new goal was being written for, so the page opens on that month again. */
export function keptNewGoalMonth(key: string): string | null {
  const kept = read()[key]?.draft;
  return kept && typeof kept.month === 'string' ? kept.month : null;
}
export function keptGoalEdit(key: string, saved: Goal): GoalDraft | null {
  const kept = read()[key];
  if (!kept || !Array.isArray(kept.draft?.actions)) return null;
  if (kept.from === asSaved(saved)) return kept.draft;
  dropGoalDraft(key);
  return null;
}
export function forgetGoalDrafts(userId: string): void {
  write(Object.fromEntries(Object.entries(read()).filter(([key]) => !key.startsWith(`${userId}|`))));
}
