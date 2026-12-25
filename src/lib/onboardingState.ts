import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';

// In a file of its own because Today's first download needs this much of onboarding.ts and no more.

/** The first 10 days (D-11, 07 C20; canvas First 10 days 1 to 6). */
export type Onboarding = { step: number; focus: string[]; blockers: string[]; completed_at: string | null; from_old_app?: boolean };

/**
 * The welcome steps a member goes through. Moved from the old app (Reviewer, #27, 12 Dec): about
 * me, the covenant, then consent and the family. No focus, blockers or starter plan, because their
 * goals came with them.
 */
export const welcomePath = (o: Pick<Onboarding, 'from_old_app'> | null | undefined): number[] =>
  o?.from_old_app ? [1, 5, 6] : [1, 2, 3, 4, 5, 6];
/** "2 of 3 steps done", for Today's card. */
export function welcomeProgress(o: Onboarding | null | undefined): { done: number; total: number } {
  const path = welcomePath(o);
  const step = o?.step ?? 1;
  return { done: Math.max(0, path.findIndex((n) => n >= step)), total: path.length };
}

export const onboardingKey = (spaceId: string, userId: string) => ['onboarding', spaceId, userId] as const;

/** The same read for the hook below and for NoSpace, which asks for it as she joins. */
export const onboardingRead = (spaceId: string, userId: string | null) => ({
  queryKey: onboardingKey(spaceId, userId ?? 'none'),
  queryFn: async () => {
    const { data, error } = await supabase()
      .from('onboarding')
      // '*' and not a column list: from_old_app only exists once its migration is on the database,
      // and a build a migration ahead of the database must still load.
      .select('*')
      .eq('space_id', spaceId)
      .eq('user_id', userId as string)
      .maybeSingle();
    if (error) throw error;
    return (data as Onboarding | null) ?? null;
  },
});

/** null: not started yet. */
export function useOnboarding(spaceId: string, userId: string | null) {
  return useQuery({ ...onboardingRead(spaceId, userId), enabled: Boolean(userId) });
}

/** "Save and finish later": the app opens normally for the rest of the day; Today keeps a checklist card. */
const LATER_KEY = 'wmt.onboarding-later';
export function finishLater(spaceId: string): void {
  try {
    window.localStorage.setItem(LATER_KEY, JSON.stringify({ spaceId, day: new Date().toISOString().slice(0, 10) }));
  } catch {
    // Storage blocked: the flow opens again next time.
  }
}
export function finishingLater(spaceId: string): boolean {
  try {
    const saved = JSON.parse(window.localStorage.getItem(LATER_KEY) ?? 'null') as { spaceId: string; day: string } | null;
    return saved?.spaceId === spaceId && saved.day === new Date().toISOString().slice(0, 10);
  } catch {
    return false;
  }
}

/**
 * SATURDAY (rehearsal, #830 25 Dec): "I've read it, Bismillah" has just finished joining on this page. In Safari the gate
 * could see her onboarding as unfinished for a moment after the tap (the saved answer reaches it a beat after the page has
 * moved to Today), send her back into the welcome steps, and the manifesto step, opened afresh, took her to the read-again
 * page. Kept in memory for this page only: a reload reads the database, which by then says she has finished.
 */
const finishedHere = new Map<string, number>();
/** Long enough for the page to settle on Today; after it, the manifesto step is the read-again page as before. */
const JUST_NOW_MS = 15_000;
export function markFinishedHere(spaceId: string, userId: string, now = Date.now()): void {
  finishedHere.set(`${spaceId}:${userId}`, now);
}
export function finishedJustNow(spaceId: string, userId: string | null, now = Date.now()): boolean {
  const at = userId === null ? undefined : finishedHere.get(`${spaceId}:${userId}`);
  return at !== undefined && now - at < JUST_NOW_MS;
}
/** Tests only: each starts with nobody finished. */
export function forgetFinishedHere(): void {
  finishedHere.clear();
}
