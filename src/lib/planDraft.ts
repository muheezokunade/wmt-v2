import { goalDraftKey, readKept, writeKept } from './goalDrafts';
import type { PlanDecision } from './goals';

/**
 * PLAN-KEEPS (UX Auditor, #27, 23 Dec): Keep, Change and Drop on Plan the month, chosen and not yet confirmed, so adding a
 * goal on the way or leaving the page never puts a dropped goal back. Kept beside the goal drafts: on this phone only, each
 * member's and each group's apart, one month at a time, and gone when they sign out. Confirming clears the choices and
 * leaves `confirmed`, as a plan that dropped every goal has nothing in the new month to show it was made.
 */
export type PlanDraft = { month: string; choice: Record<string, PlanDecision>; confirmed?: boolean };

const keyFor = (userId: string, spaceId: string) => goalDraftKey(userId, spaceId, 'plan');

export function keptPlan(userId: string | null, spaceId: string, month: string): PlanDraft {
  const kept = userId ? (readKept()[keyFor(userId, spaceId)] as PlanDraft | undefined) : undefined;
  return kept?.month === month && kept.choice && typeof kept.choice === 'object' ? kept : { month, choice: {} };
}

export function keepPlan(userId: string | null, spaceId: string, plan: PlanDraft): void {
  if (userId) writeKept({ ...readKept(), [keyFor(userId, spaceId)]: plan });
}
