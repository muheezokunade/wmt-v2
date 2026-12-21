export type StoryStatus = 'onTrack' | 'behind' | 'missed' | 'quiet' | 'none' | 'family';

/**
 * One rule for a family member's ring (UI audit 6 Dec, finding 17): on track at or above the target
 * today, quiet after QUIET_DAYS without activity, "not yet" below the target, "no ticks yet" when
 * there's no % for today (no actions yet), missed when the day closed as missed. FAMILY-PCT: the family
 * always sees each member's %, consent or not, so there's no "private" any more.
 */
export function storyStatus({ pct, target, quietDays = 0, quietAfter = 2, missed = false }: {
  pct: number | null | undefined; target: number; quietDays?: number | null; quietAfter?: number; missed?: boolean;
}): StoryStatus {
  if (missed) return 'missed';
  if ((quietDays ?? 0) >= quietAfter) return 'quiet';
  if (pct === null || pct === undefined) return 'none';
  return pct >= target ? 'onTrack' : 'behind';
}
