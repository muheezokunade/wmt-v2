import { cleaned } from './coachText';
import type { CoachAction, CoachReply } from './coachShape';

/** COACH-REPORT: "This answer isn't right". The app shows what this file makes, and the Worker makes it again from the member's own chat. */
export const REPORT_REASONS = [
  { id: 'wrong', label: 'It’s wrong' }, { id: 'unkind', label: 'It wasn’t kind' }, { id: 'religion', label: 'It’s about religion' }, { id: 'other', label: 'Something else' },
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number]['id'];
export const LINE_LONGEST = 200;
const TEXT_LONGEST = 6000;

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const TIMES: Record<CoachAction['anchor'], string> = {
  any_time: 'any time', morning: 'in the morning', after_fajr: 'after Fajr', after_zuhr: 'after Zuhr', after_asr: 'after Asr', after_maghrib: 'after Maghrib', after_isha: 'after Isha',
  evening: 'in the evening', at_time: '',
};
const time = (a: CoachAction) => (a.anchor === 'at_time' ? (a.at_time ? `at ${a.at_time.slice(0, 5)}` : '') : TIMES[a.anchor]);
const when = (a: CoachAction) => [
  a.schedule === 'daily' ? 'Every day' : a.schedule === 'weekdays' ? 'Weekdays' : (a.days ?? []).map((d) => DAYS[d]).filter(Boolean).join(', '),
  time(a),
].filter(Boolean).join(', ');

/** Only what the model wrote can be reported: our own fixed messages, and the contact, can't. */
export const reportable = (reply: CoachReply): reply is Extract<CoachReply, { say: string }> => 'say' in reply;

/** The coach's answer as text, with private things taken out as in a message. "Why it matters" isn't in it: those are the member's own words. */
export function reportText(reply: CoachReply): string {
  if (!reportable(reply)) return '';
  const lines = reply.kind === 'ask'
    ? [reply.say, reply.choices.length ? `Quick answers: ${reply.choices.join(' / ')}` : '']
    : reply.kind === 'step' ? [reply.say, `One step: ${reply.step.title}${time(reply.step) ? ` (${time(reply.step)})` : ''}. ${reply.step.reason}`]
    : reply.kind === 'rest' ? [reply.say]
    : [reply.say, `Goal: ${reply.plan.goal}`, ...reply.plan.actions.map((a, i) => `${i + 1}. ${a.title} (${when(a)}). ${a.reason}`)];
  return cleaned(lines.filter((l) => l.trim()).join('\n')).text.slice(0, TEXT_LONGEST).trim();
}
