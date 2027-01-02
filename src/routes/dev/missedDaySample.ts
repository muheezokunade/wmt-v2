import type { QueryClient } from '@tanstack/react-query';
import { missedDayKey, type MissedDayPage, type MissedDayTask } from '../../lib/missedDay';

/** MISSED-DAY-PAGE: made-up missed days. */
const ago = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
type Plan = [title: string, tapped: string | null, more?: Partial<MissedDayTask>];
const PLAN: Plan[] = [
  ['Fajr', '05:31', { anchor: 'after_fajr', builtin: 'fajr' }], ['Morning adhkar', '06:02', { anchor: 'after_fajr' }], ['Read the Quran', '06:40', { anchor: 'morning', must: true }],
  ['Drink 2 litres of water', '12:48'], ['Dhuhr', '13:20', { anchor: 'after_zuhr', builtin: 'dhuhr' }], ['90-minute deep work', '15:05', { anchor: 'at_time', at_time: '09:00' }],
  ['Asr', '16:44', { anchor: 'after_asr', builtin: 'asr' }], ['Walk 6,000 steps', '18:10', { anchor: 'at_time', at_time: '17:00' }], ['Maghrib', '18:58', { anchor: 'after_maghrib', builtin: 'maghrib' }],
  ['Isha', '20:21', { anchor: 'after_isha', builtin: 'isha' }], ['One Python lesson', '21:34', { anchor: 'at_time', at_time: '20:30' }], ['Evening adhkar', '21:40', { anchor: 'evening' }],
  ['Call my parents', '21:41'], ['No phone after 10pm', '22:20', { anchor: 'evening' }], ['Evening muhasabah', '22:31', { anchor: 'evening' }],
];

function build(day: string, left: string[], more: Partial<MissedDayPage>, change: Record<string, Partial<MissedDayTask>> = {}, plan = PLAN): MissedDayPage {
  const at = (hhmm: string) => new Date(`${day}T${hhmm}:00+01:00`).toISOString();
  const tasks = plan.map(([title, tapped, extra]): MissedDayTask => ({
    title, must: false, anchor: 'any_time', ...extra, ...(left.includes(title) || !tapped ? { state: 'left' } : { state: 'done', ticked_at: at(tapped) }), ...change[title],
  }));
  const done = tasks.filter((t) => t.state === 'done').length;
  return {
    day, own: true, status: 'missed', reason: 'must', done, total: tasks.length, pct: Math.floor((done * 100) / tasks.length), standard_pct: 80,
    lock_at: at('23:00'), time_zone: 'Africa/Lagos', tasks, overdue: [], undone: false, excused: false, set_aside: [], owed: { id: 'dev-reflection', kind: 'reflection_note' }, ...more,
  };
}
const MUST_LEFT = ['Read the Quran', 'Call my parents', 'Walk 6,000 steps'];

/**
 * /dev/today/missed/<yesterday>: a MUST left at 80%. ?why=under, overdue, nothing, both (a MUST and under 80%), undone,
 * pardoned, aside (excused days, as the member sees them), late (a tick after the close), long (20 actions, long names), none.
 */
export function seedMissedDay(qc: QueryClient, spaceId: string, params: URLSearchParams) {
  const day = ago(1);
  const saved = { 'One Python lesson': { saved_at: new Date(`${day}T22:10:00+01:00`).toISOString() } };
  const under = ['Call my parents', 'Walk 6,000 steps', '90-minute deep work', 'Evening adhkar', 'No phone after 10pm', 'Evening muhasabah'];
  const samples: Record<string, () => MissedDayPage | null> = {
    under: () => build(day, under, { reason: 'under' }, saved),
    both: () => build(day, [...under, 'Read the Quran'], {}),
    overdue: () => build(day, [], { reason: 'overdue', overdue: [{ kind: 'reflection_note', day: ago(3), to: null }] }),
    nothing: () => build(day, PLAN.map(([t]) => t), {}),
    undone: () => build(day, MUST_LEFT, { status: 'pardoned', undone: true, owed: null }),
    pardoned: () => build(day, MUST_LEFT, { status: 'pardoned', owed: null }),
    aside: () => build(day, MUST_LEFT, { excused: true, set_aside: [{ title: 'Fast on Mondays', why: 'excused' }] }),
    late: () => build(day, MUST_LEFT, {}, { 'Read the Quran': { state: 'late', ticked_at: new Date(`${day}T23:20:00+01:00`).toISOString() } }),
    long: () => build(day, ['Read Surah Al-Kahf (Juz 15 and 16) with tafsir before Jumu’ah, then call my parents and my grandmother'], {}, {},
      [...PLAN.map(([t, at, more]): Plan => [t, at, { ...more, must: false }]), ['Read Surah Al-Kahf (Juz 15 and 16) with tafsir before Jumu’ah, then call my parents and my grandmother', '21:00', { must: true }],
        ['Alhamdulillahirabbilalameen'.repeat(3), '21:10'], ['Stretch', '21:12'], ['Plan tomorrow', '21:15'], ['Sleep by 10:30pm', '22:35']]),
    none: () => null,
    // PRAYERS-APART: ?why=prayer, every own action done and Asr left (her own page, with the prayers apart).
    prayer: () => {
      const page = build(day, ['Asr'], { reason: 'prayer', owed: { id: 'dev-donation', kind: 'donation' } },
        { Asr: { must: true } });   // the MUST is for yesterday's app; this page ignores it
      const own = page.tasks.filter((t) => !t.builtin);
      return { ...page, done: own.filter((t) => t.state === 'done').length, total: own.length, pct: 100,
        prayers: { due: 5, done: 4, left: ['asr'], compulsory: true } };
    },
  };
  qc.setQueryData(missedDayKey(spaceId, day, null), (samples[params.get('why') ?? ''] ?? (() => build(day, MUST_LEFT, {}, saved)))());
}

/** As an admin reads them: nothing of what only the member may see. The same members and days as the sample queue. */
export function seedMemberDays(qc: QueryClient, spaceId: string) {
  const forAdmin = (day: string, first_name: string, left: string[], reason: MissedDayPage['reason'], overdue: MissedDayPage['overdue'] = []) => {
    const page = { ...build(day, left, { own: false, reason, overdue }), first_name };
    for (const own of ['undone', 'excused', 'set_aside', 'owed'] as const) delete page[own];
    return page;
  };
  const keep = (day: string, member: string, page: MissedDayPage) => qc.setQueryData(missedDayKey(spaceId, day, member), page);
  // ADMIN-DAY-WORDS: as the database answers for a MUST left since the prayers stand apart: its name, no %, counts or list.
  const must: Partial<MissedDayPage> = { ...forAdmin(ago(2), 'Tunde', MUST_LEFT, 'compulsory'), tasks: [], musts: ['Read the Quran'] };
  for (const gone of ['pct', 'done', 'total'] as const) delete must[gone];
  keep(ago(2), 't', must as MissedDayPage);
  keep(ago(1), 'h', forAdmin(ago(1), 'Halimah', ['Isha', 'One Python lesson', 'Call my parents', 'Evening adhkar', 'Walk 6,000 steps', 'No phone after 10pm', 'Evening muhasabah'], 'overdue',
    [{ kind: 'reflection_note', day: ago(3), to: null }]));
}
