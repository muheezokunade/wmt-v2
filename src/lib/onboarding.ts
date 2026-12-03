import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import type { GoalDraft } from './goals';

/** The first 10 days (D-11, 07 C20; canvas First 10 days 1 to 6). */
export type Onboarding = { step: number; focus: string[]; blockers: string[]; completed_at: string | null };

export const onboardingKey = (spaceId: string, userId: string) => ['onboarding', spaceId, userId] as const;

/** null: not started yet. */
export function useOnboarding(spaceId: string, userId: string | null) {
  return useQuery({
    queryKey: onboardingKey(spaceId, userId ?? 'none'),
    enabled: Boolean(userId),
    queryFn: async () => {
      const { data, error } = await supabase()
        .from('onboarding')
        .select('step, focus, blockers, completed_at')
        .eq('space_id', spaceId)
        .eq('user_id', userId as string)
        .maybeSingle();
      if (error) throw error;
      return (data as Onboarding | null) ?? null;
    },
  });
}

async function rpc<T = unknown>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase().rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}
export const saveOnboarding = (spaceId: string, step: number, focus?: string[], blockers?: string[]): Promise<void> =>
  rpc<void>('save_onboarding', { p_space: spaceId, p_step: step, p_focus: focus ?? null, p_blockers: blockers ?? null });
export const acceptCovenant = (spaceId: string) => rpc<string>('accept_covenant', { p_space: spaceId });
export const giveFamilyConsent = () => rpc<void>('give_family_consent');
export const completeOnboarding = (spaceId: string) => rpc<string>('complete_onboarding', { p_space: spaceId });

/** Step 1 (DEC-26, DEC-33): name, Brother/Sister once, 18+. */
export async function saveAboutMe(userId: string, firstName: string, gender: 'brother' | 'sister' | null, adult: boolean): Promise<void> {
  const patch: Record<string, unknown> = { first_name: firstName.trim() };
  if (gender) patch.gender = gender;
  if (adult) patch.adult_confirmed_at = new Date().toISOString();
  const { error } = await supabase().from('profiles').update(patch).eq('id', userId);
  if (error) throw new Error(error.message);
}

export const FOCUS = [
  { id: 'salah', label: 'Pray on time' },
  { id: 'quran', label: "Qur'an" },
  { id: 'fitness', label: 'Fitness' },
  { id: 'study', label: 'Study' },
  { id: 'career', label: 'Career' },
  { id: 'business', label: 'Business' },
  { id: 'finances', label: 'Finances' },
  { id: 'family', label: 'Family' },
  { id: 'sleep', label: 'Sleep' },
  { id: 'character', label: 'Character' },
];

export const BLOCKERS = [
  { id: 'fade_day_4', label: 'I start strong, then fade by day 4' },
  { id: 'work', label: 'Work swallows the day' },
  { id: 'forget', label: "I forget until it's late" },
  { id: 'phone', label: 'My phone eats my evenings' },
  { id: 'nobody_notices', label: 'Nobody notices when I stop' },
];

/** The starter plan (canvas step 4): one small daily action each, as its own goal. */
export type StarterAction = { key: string; label: string; pillar: GoalDraft['pillar']; when: string; focus: string[]; goal: Omit<GoalDraft, 'month'> };
const one = (title: string, pillar: GoalDraft['pillar'], target_value: number, target_unit: string, action: GoalDraft['actions'][number]): Omit<GoalDraft, 'month'> => ({
  pillar, title, why: '', target_value, target_unit, actions: [action],
});
export const STARTER_PLAN: StarterAction[] = [
  { key: 'salah', label: 'Pray all five on time', pillar: 'faith', when: 'Through the day', focus: ['salah'],
    goal: one('Pray all five on time', 'faith', 150, 'prayers on time', { title: 'Pray all five on time', schedule: 'daily', days: null, anchor: 'any_time', at_time: null, must: true }) },
  { key: 'quran', label: "Read 2 pages of Qur'an", pillar: 'faith', when: 'After Fajr', focus: ['quran', 'salah'],
    goal: one("Read Qur'an every day", 'faith', 60, 'pages', { title: "Read 2 pages of Qur'an", schedule: 'daily', days: null, anchor: 'after_fajr', at_time: null, must: false }) },
  { key: 'walk', label: 'Walk for 20 minutes', pillar: 'health', when: 'After Asr', focus: ['fitness'],
    goal: one('Walk every day', 'health', 30, 'walks', { title: 'Walk for 20 minutes', schedule: 'daily', days: null, anchor: 'after_asr', at_time: null, must: false }) },
  { key: 'sleep', label: 'Phone away by 10pm', pillar: 'health', when: 'Evening', focus: ['sleep', 'family', 'character'],
    goal: one('Sleep earlier', 'health', 30, 'nights', { title: 'Phone away by 10pm', schedule: 'daily', days: null, anchor: 'evening', at_time: null, must: false }) },
  { key: 'focus', label: 'One focused work session', pillar: 'work', when: 'Morning', focus: ['career', 'business', 'study', 'finances'],
    goal: one('Do focused work', 'work', 20, 'focused sessions', { title: 'One focused work session', schedule: 'weekdays', days: null, anchor: 'morning', at_time: null, must: false }) },
];

/** Starter actions picked from what the member wants (always at least salah), 3 to 5. */
export function suggestPlan(focus: string[]): string[] {
  const picked = STARTER_PLAN.filter((a) => a.key === 'salah' || a.focus.some((f) => focus.includes(f))).map((a) => a.key);
  for (const a of STARTER_PLAN) if (picked.length < 3 && !picked.includes(a.key)) picked.push(a.key);
  return picked.slice(0, 5);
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

const FAILURES: Record<string, string> = {
  name_needed: 'Tell us your first name first.',
  gender_needed: 'Choose Brother or Sister first.',
  adult_needed: 'WMT is for members aged 18 and over.',
  covenant_needed: 'Accept the covenant first.',
  consent_needed: 'Agree to your family seeing your day first.',
};
export function onboardingMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error ?? '');
  const key = Object.keys(FAILURES).find((k) => message.includes(k));
  return key ? (FAILURES[key] ?? '') : 'Something went wrong on our side. Please try again.';
}
