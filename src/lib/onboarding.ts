import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import { wentWrong } from './wentWrong';

export * from './onboardingState';

export type FamilyConsent = {
  /** false: the database is older than A-02 and keeps one consent on the profile. */
  perSpace: boolean;
  /** When the member agreed that their Buddy Family in this Space sees their day; null: not yet. */
  at: string | null;
};
export const familyConsentKey = (spaceId: string, userId: string) => ['family-consent', spaceId, userId] as const;

/** A-02 (#332): the member's family consent in this Space, from their membership. */
export function useFamilyConsent(spaceId: string, userId: string | null) {
  return useQuery({
    queryKey: familyConsentKey(spaceId, userId ?? 'none'),
    enabled: Boolean(userId),
    queryFn: async (): Promise<FamilyConsent> => {
      const { data, error } = await supabase()
        .from('memberships')
        // '*' and not a column list: family_visibility_at only exists once A-02 is on the database.
        .select('*')
        .eq('space_id', spaceId)
        .eq('user_id', userId as string)
        .maybeSingle();
      if (error) throw error;
      const row = data as Record<string, unknown> | null;
      const perSpace = Boolean(row && 'family_visibility_at' in row);
      return { perSpace, at: perSpace ? ((row?.family_visibility_at as string | null) ?? null) : null };
    },
  });
}

/** RULES-FIRST: when they first accepted this Space's rules. Their Day 1 is the day after; null: not yet. */
export function useRulesAccepted(spaceId: string, userId: string | null, on = true) {
  return useQuery({
    queryKey: ['rules-accepted', spaceId, userId ?? 'none'],
    enabled: Boolean(userId) && on,
    queryFn: async (): Promise<string | null> => {
      const { data, error } = await supabase().from('covenant_acceptances').select('accepted_at')
        .eq('space_id', spaceId).eq('user_id', userId as string).order('accepted_at').limit(1).maybeSingle();
      if (error) throw error;
      return (data as { accepted_at: string } | null)?.accepted_at ?? null;
    },
  });
}

/** Whether the member has agreed in this Space; the profile's consent counts only on a database older than A-02. */
export const hasFamilyConsent = (consent: FamilyConsent | undefined, profileConsentAt: string | null | undefined): boolean =>
  consent?.perSpace ? Boolean(consent.at) : Boolean(profileConsentAt);

/** The rules she's asked to accept, as this Space has them now. */
export type SpaceRules = {
  standard: number; lockTime: string; mustFails: boolean; reflectionMinutes: number; notesDue: string;
  buddyMinutes: number; pledgeKobo: number; pledgeHours: number; leave: number; pardon: boolean;
};
export const spaceRulesKey = (spaceId: string) => ['space-rules', spaceId] as const;
export function useSpaceRules(spaceId: string) {
  return useQuery({
    queryKey: spaceRulesKey(spaceId),
    queryFn: async (): Promise<SpaceRules> => {
      const { data, error } = await supabase()
        .from('space_settings')
        .select('daily_standard_pct, lock_time, non_negotiable_miss_is_missed_day, miss_reflection_note, reflection_note_min_seconds, miss_notes_due_time, miss_buddy_note, buddy_note_min_seconds, miss_pledge_kobo, miss_pledge_due_hours, leave_credits_per_month, standin_pardon')
        .eq('space_id', spaceId)
        .single();
      if (error) throw error;
      const d = data as Record<string, unknown>;
      return {
        standard: Number(d.daily_standard_pct), lockTime: String(d.lock_time), mustFails: d.non_negotiable_miss_is_missed_day !== false,
        reflectionMinutes: d.miss_reflection_note ? Math.round(Number(d.reflection_note_min_seconds) / 60) : 0, notesDue: String(d.miss_notes_due_time),
        buddyMinutes: d.miss_buddy_note ? Math.round(Number(d.buddy_note_min_seconds) / 60) : 0,
        pledgeKobo: Number(d.miss_pledge_kobo ?? 0), pledgeHours: Number(d.miss_pledge_due_hours), leave: Number(d.leave_credits_per_month), pardon: Boolean(d.standin_pardon),
      };
    },
  });
}
/** "23:00:00" as "11pm", "21:30:00" as "9:30pm". */
export function clockLabel(time: string): string {
  const [h = 0, m = 0] = time.split(':').map(Number);
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''}${h < 12 ? 'am' : 'pm'}`;
}
export const rulesMessage = (error: unknown): string =>
  /failed to fetch|load failed|networkerror|fetch failed/i.test(error instanceof Error ? error.message : String((error as { message?: string } | null)?.message ?? ''))
    ? 'You seem to be offline. Check your connection and try again.'
    : 'Something went wrong on our side. Please try again.';

async function rpc<T = unknown>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase().rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}
export const saveOnboarding = (spaceId: string, step: number, focus?: string[], blockers?: string[]): Promise<void> =>
  rpc<void>('save_onboarding', { p_space: spaceId, p_step: step, p_focus: focus ?? null, p_blockers: blockers ?? null });
/** The rules versions, as covenant_acceptances keeps them: before the prayers stand apart, and from then. */
export type RulesShown = '2026-12' | '2027-01';
/**
 * SHOWN (Reviewer, #830 28 Dec 12:59): "I commit" says which rules were on the screen, so what's kept is what she read.
 * The server keeps '2027-01' only when the app says so and the date agrees. A database without the two-argument
 * version (before 997550, or after its undo) answers PGRST202, and then it's called as before, so a tap never fails.
 */
export async function acceptCovenant(spaceId: string, shown: RulesShown): Promise<string> {
  const { data, error } = await supabase().rpc('accept_covenant', { p_space: spaceId, p_shown: shown });
  if (!error) return data as string;
  if (error.code === 'PGRST202') return rpc<string>('accept_covenant', { p_space: spaceId });
  throw new Error(error.message);
}
/**
 * A-02 (#332): the family consent is for one Space. A database older than the A-02 migration has
 * only the no-argument version (one consent for every Space), so a build a migration ahead still
 * works there. Remove the fallback once A-02 is on every database.
 */
export async function giveFamilyConsent(spaceId: string): Promise<void> {
  const { error } = await supabase().rpc('give_family_consent', { p_space: spaceId });
  if (!error) return;
  if (error.code === 'PGRST202') {
    await rpc<void>('give_family_consent');
    return;
  }
  throw new Error(error.message);
}
export const completeOnboarding = (spaceId: string) => rpc<string>('complete_onboarding', { p_space: spaceId });

/** Step 1 (DEC-26, DEC-33): name, Brother/Sister once, 18+. */
export async function saveAboutMe(userId: string, firstName: string, gender: 'brother' | 'sister' | null, adult: boolean): Promise<void> {
  const patch: Record<string, unknown> = { first_name: firstName.trim() };
  if (gender) patch.gender = gender;
  if (adult) patch.adult_confirmed_at = new Date().toISOString();
  const { error } = await supabase().from('profiles').update(patch).eq('id', userId);
  if (error) throw new Error(error.message);
}

export type FreeName = { /** The name asked for. */ name: string; /** The nearest one nobody has: itself, or "Fatima 2". */ free: string | null };
/** FREE-NAME: a free name near this one, or near the one on their saved place when none is given. Null when there's no telling, or not within 4 seconds. */
export async function freeName(name?: string): Promise<FreeName | null> {
  try {
    const late = new Promise<null>((give) => { setTimeout(() => give(null), 4000); });
    const answer = await Promise.race([supabase().rpc('free_name', name === undefined ? {} : { p_name: name }), late]);
    return !answer || answer.error ? null : (answer.data as FreeName | null);
  } catch {
    return null;
  }
}

const FAILURES: Record<string, string> = {
  too_soon: 'You changed your time zone less than 30 days ago, so it stays as it is for now. Press Continue to go on.',
  name_needed: 'Tell us your first name first.',
  gender_needed: 'Choose Brother or Sister first.',
  adult_needed: 'WMT is for members aged 18 and over.',
  covenant_needed: 'Accept the covenant first.',
  consent_needed: 'Agree to your family seeing your day first.',
};
export function onboardingMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error ?? '');
  const key = Object.keys(FAILURES).find((k) => message.includes(k));
  return key ? (FAILURES[key] ?? '') : wentWrong(error);
}
