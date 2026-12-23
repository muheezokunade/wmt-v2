import type { GoalDraft } from './goals';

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
  { key: 'quran', label: "Read 2 pages of Qur'an", pillar: 'faith', when: 'After Fajr', focus: ['quran', 'salah'],
    goal: one("Read Qur'an every day", 'faith', 60, 'pages', { title: "Read 2 pages of Qur'an", schedule: 'daily', days: null, anchor: 'after_fajr', at_time: null, must: false, amount: 2 }) },
  { key: 'walk', label: 'Walk for 20 minutes', pillar: 'health', when: 'After Asr', focus: ['fitness'],
    goal: one('Walk every day', 'health', 30, 'walks', { title: 'Walk for 20 minutes', schedule: 'daily', days: null, anchor: 'after_asr', at_time: null, must: false }) },
  { key: 'sleep', label: 'Phone away by 10pm', pillar: 'health', when: 'Evening', focus: ['sleep', 'family', 'character'],
    goal: one('Sleep earlier', 'health', 30, 'nights', { title: 'Phone away by 10pm', schedule: 'daily', days: null, anchor: 'evening', at_time: null, must: false }) },
  // QA-1b (#27, 19 Dec): weekdays only (Mon–Fri), so it isn't in a Saturday or Sunday plan; say so here.
  { key: 'focus', label: 'One focused work session', pillar: 'work', when: 'Weekday mornings', focus: ['career', 'business', 'study', 'finances'],
    goal: one('Do focused work', 'work', 20, 'focused sessions', { title: 'One focused work session', schedule: 'weekdays', days: null, anchor: 'morning', at_time: null, must: false }) },
];

/** Starter actions picked from what the member wants, 3 to 5. The five prayers are built in (D-14). */
export function suggestPlan(focus: string[]): string[] {
  const picked = STARTER_PLAN.filter((a) => a.focus.some((f) => focus.includes(f))).map((a) => a.key);
  for (const a of STARTER_PLAN) if (picked.length < 3 && !picked.includes(a.key)) picked.push(a.key);
  return picked.slice(0, 5);
}
