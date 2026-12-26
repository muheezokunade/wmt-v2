import { GOAL_TEMPLATES, WEEKDAYS, clock, type Action, type Anchor, type GoalDraft } from '../../lib/goals';
import { STARTER_PLAN } from '../../lib/starterPlan';

/** GOAL-TIME: the words an action is said in, on its row, its sheet and its page. */
export const PRAYER_TIMES: Array<{ id: Anchor; label: string; key: 'fajr' | 'dhuhr' | 'asr' | 'maghrib' | 'isha' }> = [
  { id: 'after_fajr', label: 'After Fajr', key: 'fajr' },
  { id: 'after_zuhr', label: 'After Dhuhr', key: 'dhuhr' },
  { id: 'after_asr', label: 'After Asr', key: 'asr' },
  { id: 'after_maghrib', label: 'After Maghrib', key: 'maghrib' },
  { id: 'after_isha', label: 'After Isha', key: 'isha' },
];
/** Morning and Evening aren't offered any more; an action that has one keeps it and says so. */
const OLD: Partial<Record<Anchor, string>> = { morning: 'Morning', evening: 'Evening' };
const PRAYERS = PRAYER_TIMES;

/** "Every day", "Weekdays", "Mon, Wed, Fri". */
export function oftenWords(a: Pick<Action, 'schedule' | 'days'>): string {
  if (a.schedule === 'daily') return 'Every day';
  if (a.schedule === 'weekdays') return 'Weekdays';
  return (a.days ?? []).map((d) => WEEKDAYS[d]).join(', ') || 'Choose days';
}
/** "After Fajr", "9:30pm", "Morning" (kept from before), or null for any time. */
export function whenWords(a: Pick<Action, 'anchor' | 'at_time'>): string | null {
  if (a.anchor === 'at_time') return a.at_time ? clock(a.at_time) : null;
  return PRAYERS.find((p) => p.id === a.anchor)?.label ?? OLD[a.anchor] ?? null;
}
/** The closed row's line: "Every day · After Fajr". */
export const actionLine = (a: Action) => [oftenWords(a), whenWords(a)].filter(Boolean).join(' · ');
/** "Every Monday, Wednesday and Friday, after Fajr. If you miss it, the day is missed." */
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export function actionSentence(a: Action, mustCounts = true): string {
  const days = (a.days ?? []).map((d) => DAY_NAMES[d]!);
  const how = a.schedule === 'daily' ? 'Every day' : a.schedule === 'weekdays' ? 'Every weekday'
    : days.length ? `Every ${days.length > 1 ? `${days.slice(0, -1).join(', ')} and ${days[days.length - 1]}` : days[0]}` : 'On the days you choose';
  const at = a.anchor === 'at_time' && a.at_time ? `at ${clock(a.at_time)}`
    : PRAYERS.some((p) => p.id === a.anchor) ? PRAYERS.find((p) => p.id === a.anchor)!.label.replace(/^After/, 'after')
      : OLD[a.anchor]?.toLowerCase().replace(/^/, 'in the ') ?? null;
  return `${how}${at ? `, ${at}` : ''}.${a.must && mustCounts ? ' If you miss it, the day is missed.' : ''}`;
}

/** Three ideas for a part of life, from the goals and the starter plan we already offer. */
export function ideasFor(pillar: GoalDraft['pillar']): string[] {
  const all = [...STARTER_PLAN.filter((a) => a.pillar === pillar).map((a) => a.goal.actions[0]!.title),
    ...GOAL_TEMPLATES.filter((t) => t.pillar === pillar).flatMap((t) => t.actions.map((a) => a.title))];
  return [...new Set(all)].slice(0, 3);
}

