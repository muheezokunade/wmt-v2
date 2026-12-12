export type StoryStatus = 'onTrack' | 'behind' | 'missed' | 'quiet' | 'private' | 'family';

/**
 * One rule for a family member's ring (UI audit 6 Dec, finding 17): on track at or above the target
 * today, quiet after QUIET_DAYS without activity, "not yet" below the target, private when they
 * don't share their day (Dec-15 consent), missed when the day closed as missed.
 */
export function storyStatus({ pct, target, quietDays = 0, quietAfter = 2, missed = false }: {
  pct: number | null | undefined; target: number; quietDays?: number | null; quietAfter?: number; missed?: boolean;
}): StoryStatus {
  if (missed) return 'missed';
  if ((quietDays ?? 0) >= quietAfter) return 'quiet';
  if (pct === null || pct === undefined) return 'private';
  return pct >= target ? 'onTrack' : 'behind';
}
