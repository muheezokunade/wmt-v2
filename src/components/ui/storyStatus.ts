export type StoryStatus = 'onTrack' | 'behind' | 'missed' | 'quiet' | 'none' | 'paused' | 'family';

/** The same words wherever a member's day is shown: Today, the feed's strip and the Family tab. */
export const STORY_WORD: Record<StoryStatus, string> = {
  onTrack: 'on track', behind: 'not yet', missed: 'missed', quiet: 'quiet', none: 'no ticks yet', paused: 'on pause', family: 'family',
};

/**
 * One rule for a family member's ring (UI audit 6 Dec, finding 17): on track at or above the target
 * today, quiet after QUIET_DAYS without activity, "not yet" below the target, "no ticks yet" when
 * there's no % for today (no actions yet), missed when the day closed as missed. FAMILY-PCT: the family
 * always sees each member's %, consent or not, so there's no "private" any more.
 */
export function storyStatus({ pct, target, quietDays = 0, quietAfter = 2, missed = false, paused = false, mustLeft = 0 }: {
  pct: number | null | undefined; target: number; quietDays?: number | null; quietAfter?: number; missed?: boolean;
  /** FAMILY-MUST: a non-negotiable still open makes the day missed, so not on track whatever the %. */
  mustLeft?: number | null;
  /** PAUSE-REQUEST: on a full pause the family sees "on pause" (never why, or a partial pause). */
  paused?: boolean;
}): StoryStatus {
  if (paused) return 'paused';
  if (missed) return 'missed';
  if ((quietDays ?? 0) >= quietAfter) return 'quiet';
  if (pct === null || pct === undefined) return 'none';
  return pct >= target && !mustLeft ? 'onTrack' : 'behind';
}
