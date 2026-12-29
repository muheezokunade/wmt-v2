import { prayersApartKey } from '../../lib/prayersApartDay';
import { seedMissedDay } from './missedDaySample';
import { useState } from 'react';
import { AppShell } from '../../app/AppShell';
import { CoachApiContext, coachKey } from '../../lib/coach';
import { pretend } from './CoachPreview';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Outlet } from 'react-router-dom';
import { SpaceContext } from '../../app/space';
import { AuthContext } from '../../lib/auth';
import { beltFor, myBeltKey, type BeltKey, type MyBelt } from '../../lib/belts';
import { myExtensionKey } from '../../lib/extensions';
import { familySpaceKey } from '../../lib/familySpace';
import { pastEntriesKey, type PastEntry } from '../../lib/journal';
import { isFriday } from '../../lib/prayer';
import { membershipKey, type Membership } from '../../lib/membership';
import { missItemsKey, type MissItem } from '../../lib/missed';
import { buddyNoteForMeKey } from '../../lib/buddy';
import { overdueKey, type OverdueItem } from '../../lib/overdue';
import { sleptOffDayKey, sleptOffKey, type SleptOffDay, type SleptOffState } from '../../lib/sleptOff';
import { onboardingKey, type Onboarding } from '../../lib/onboarding';
import { taskTargetsKey } from '../../lib/actionTarget';
import { mySpacesKey } from '../../lib/spaces';
import { myDayKey, type MissedReason, type MyDay } from '../../lib/today';
import { monthRecapKey, reviewMonthFor } from '../../lib/monthReview';
import { profileKey } from '../../lib/you';
import { previewClock } from './todayPreviewClock';
import { prayerLocationKey, todayIn } from '../../lib/prayerLocation';
import { salahFlagKey } from '../../lib/salahAlerts';
import { notificationSettingsKey } from '../../lib/notificationTopics';
import { addDays } from '../../lib/excused';

/**
 * /dev/today: the D-02 Today screen with sample data and no sign-in (canvas "Today (chosen)").
 * EXCUSED-2: ?sister&excused is a sister on excused days (Remember Allaah, two actions set aside, End now).
 * MY-BUDDY: Abdullah is the buddy; ?nobuddy has none, ?missed owes him a voice note, ?heard has one from him to hear.
 * ?lock=30 puts the lock 30 minutes away; ?locked shows the day after the lock; ?missed puts
 * a buddy note on the one card, ?overdue an overdue reflection (D-05). The item screens are at
 * /dev/today/item/dev-reflection, dev-buddy, dev-donation and dev-heard. Ticks stay in this browser's queue
 * (nothing talks to Supabase). D-16: ?new is a brand-new member's first day (no actions today, no
 * family yet, tomorrow's plan); add &nocity for one who hasn't set a prayer city. D-18:
 * /dev/today/close is Close your day with sample past entries (voice notes don't play here).
 * MISSED-DAY-PAGE: /dev/today/missed/<yesterday>, with ?why= (see missedDaySample).
 * D-21: ?slept&overdue offers "I slept off"; /dev/today/slept-off/<yesterday> is the reopened day.
 * COACH-BUTTON: ?coach=<a state of /dev/coach> has the whole app frame round it, with the coach's button.
 * OVERDUE-UX: ?fee is the membership fee past its grace, with payments off.
 * FEE-DEADLINE: ?feedue is the fee due 2 days ago, unpaid, with its deadline (11pm Lagos) 3 days from now.
 * PLACE-ACTIONS: ?moved is a moved member with eight "Any time" actions (the Place your actions card).
 * GOAL-REF: with ?moved, three of them show a daily target.
 * D-19: ?date=YYYY-MM-DD shows Today on that date (a Friday: "Jumu'ah or Dhuhr", and Jumu'ah on the
 * arc once prayer times load); ?at=HH:MM sets the clock in Lagos. A Ramadan night (the same dates as
 * private.ramadan_periods) adds Taraweeh, and without ?at the clock is then 21:30, after Isha, so it
 * shows at once. Tick it to see the ring and "x of y done" stay put.
 */
const SPACE = { id: 'dev-space', slug: 'wmt', name: 'We Move Tomorrow', role: 'member' as const };
const USER = { id: 'me', email: 'member@example.test' };
/** PRAYER-STILL: a made-up saved location near Lagos, for ?located. */
const DEV_LOCATION = { lat: 6.45, lng: 3.39, label: 'Near you', tz: 'Africa/Lagos' };
const MOVED_ACTIONS = ['Do Istighfar', 'Do Skincare', 'Follow my Diet', 'Gym workout', 'Read 10 pages', 'Drink 2 litres of water', 'Journal', 'Call my parents'];

/** MISS-REASON: ?locked=must, =overdue or =under is a day of ten actions that closed as missed, and why. */
const MISSED: Record<string, { undone: string[]; pct: number }> = {
  must: { undone: ['t4', 't5'], pct: 80 },
  overdue: { undone: [], pct: 100 },
  under: { undone: ['salah-asr', 'salah-isha', 't3', 't5'], pct: 60 },
  // PRAYERS-APART: ?apart&locked=prayer, every own action done and Isha left.
  prayer: { undone: ['salah-isha'], pct: 100 },
};
function closedAsMissed(data: MyDay): MyDay {
  const reason = new URLSearchParams(window.location.search).get('locked') as MissedReason | null;
  const missed = reason ? MISSED[reason] : undefined;
  // A day that counted: everything but the walk.
  if (!missed) return data.result ? { ...data, tasks: data.tasks.map((t) => ({ ...t, done: t.id !== 't6' })), result: { status: 'met', pct: 92 } } : data;
  return {
    ...data,
    tasks: data.tasks.slice(0, 10).map((t) => ({ ...t, done: !missed.undone.includes(t.id) })),
    result: { status: 'missed', pct: missed.pct, reason },
  };
}

function sample(): MyDay {
  const params = new URLSearchParams(window.location.search);
  const { day, now, ramadan } = previewClock(window.location.search);
  // 23:00 in Lagos (22:00 UTC) today, unless ?lock=<minutes> or ?locked.
  const lockAt = params.has('locked') ? now - 5 * 60_000 : params.has('lock') ? now + Number(params.get('lock')) * 60_000 : Date.parse(`${day}T22:00:00Z`);
  const task = (id: string, title: string, anchor: MyDay['tasks'][number]['anchor'], at: string | null, done: boolean, must = false) => ({
    id, title, anchor, at_time: at, must, goal_id: 'g1', pillar: 'faith' as const, done: !params.has('nonedone') && (done || params.has('alldone')), // ?alldone: every action done; ?nonedone: none
  });
  return {
    day,
    now: new Date(now).toISOString(),
    lock_at: new Date(lockAt).toISOString(),
    time_zone: 'Africa/Lagos',
    standard_pct: 80,
    tasks: [
      // D-14: the five built-in prayers (no goal). ?sister shows Dec-38. D-19: on a Friday (or with
      // ?friday) Dhuhr is "Jumu'ah or Dhuhr", as tasks_on names it.
      ...(['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as const).map((k, i) => ({
        id: `salah-${k}`,
        title: k === 'dhuhr' && (params.has('friday') || isFriday(day)) ? "Jumu'ah or Dhuhr" : ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'][i]!, anchor: (['after_fajr', 'after_zuhr', 'after_asr', 'after_maghrib', 'after_isha'] as const)[i]!,
        at_time: null, must: false, goal_id: null, pillar: 'faith' as const, done: !params.has('nonedone') && (i < Number(params.get('prayers') ?? 2) || params.has('alldone')), builtin: k, // ?prayers=N: the first N ticked
      })),
      // PLACE-ACTIONS: ?moved is a member moved from the old app: eight actions, all "Any time".
      ...(params.has('moved') ? MOVED_ACTIONS.map((title, i) => task(`m${i + 1}`, title, 'any_time', null, false)) : []),
      ...(params.has('moved') ? [] : [
      task('t1', 'Pray Fajr on time', 'at_time', '05:20', true, true),
      task('t2', "Read 2 pages of Qur'an", 'after_fajr', null, true),
      task('t3', 'Morning adhkar', 'at_time', '06:00', true),
      task('t4', '90-minute deep work', 'at_time', '09:00', true, true),
      task('t5', 'Drink 2 litres of water', 'any_time', null, true),
      task('t6', 'Walk 6,000 steps', 'at_time', '17:00', false),
      task('t7', 'One Python lesson', 'at_time', '20:30', false, true),
      task('t8', 'Evening muhasabah', 'evening', null, false),
      ]),
    ],
    result: params.has('locked') ? { status: 'met', pct: 80 } : null,
    yesterday: { status: 'met', pct: 88 },
    stats: { coins: 46, xp: 2860, streak: 12, best_streak: 20 },
    week: { on_track: 4, closed: 4 },
    // SOLO: ?solo, a solo member (no family) with a buddy (&nobuddy: none yet); ?buddyout, a member of Ihsan whose buddy is solo.
    ...(params.has('solo') || params.has('buddyout') ? {
      solo: params.has('solo'),
      buddy: params.has('nobuddy') ? null : { user_id: 's1', first_name: 'Sulaiman', family_name: null, same_family: false, pct: 80, must_left: null },
    } : {}),
    family: params.has('solo') ? null : {
      id: 'f1',
      name: 'Ihsan',
      members: [
        { user_id: 'me', first_name: 'Muheez', me: true, buddy: false, pct: 62 },
        { user_id: 'u1', first_name: new URLSearchParams(window.location.search).has('long') ? 'Abdulrahmaniyyah-Oluwaseunfunmi' : 'Abdullah', me: false, buddy: !params.has('nobuddy') && !params.has('buddyout'), pct: 90,
          must_left: params.has('familymust') ? 1 : null }, // FAMILY-MUST: ?familymust
        { user_id: 'u2', first_name: 'Halimah', me: false, buddy: false, pct: 100 },
        { user_id: 'u3', first_name: 'Yusuf', me: false, buddy: false, pct: 40 },
        { user_id: 'u4', first_name: 'Zainab', me: false, buddy: false, pct: null },
      ],
    },
    has_goals: true,
    prayers_first: params.has('prayersfirst'), // FIRST-PRAYERS: ?prayersfirst, the first day the prayers count
    plan_month: params.has('plan') ? `${day.slice(0, 8)}01` : null,
    // D-19: ?ramadan, or a ?date on a Ramadan night, shows the night's Taraweeh bonus.
    // EXCUSED-2: ?excused (with ?sister) is a sister on excused days: back in three days, two actions set aside.
    excused: params.has('excused') ? { ends_on: new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10) } : null,
    set_aside: params.has('excused')
      ? [
          { id: 'x1', title: "Read 2 pages of Qur'an from the Mushaf", anchor: 'after_fajr', at_time: null, must: false, goal_id: 'g1', pillar: 'faith' },
          { id: 'x2', title: 'Tahajjud', anchor: 'evening', at_time: null, must: true, goal_id: 'g1', pillar: 'faith' },
        ]
      // PAUSE-REQUEST: ?paused is a day inside an approved partial pause: one action paused.
      : params.has('paused')
        ? [{ id: 'p1', title: 'Gym session', anchor: 'evening', at_time: null, must: true, goal_id: 'g2', pillar: 'health', why: 'paused' as const }]
        : [],
    bonus: ramadan
      ? [{ id: 'taraweeh', title: 'Taraweeh', anchor: 'after_isha', at_time: null, must: false, goal_id: null, pillar: 'faith', done: false, builtin: 'taraweeh', bonus: true }]
      : [],
  };
}

/** ?rules: a new member who hasn't accepted the rules yet (RULES-FIRST). */
const noRules = () => new URLSearchParams(window.location.search).has('rules');
const isNew = () => noRules() || new URLSearchParams(window.location.search).has('new');

/** D-16: what a new member's tomorrow holds: the five prayers and a starter plan. */
function tomorrowSample() {
  const day = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const keys = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as const;
  const anchors = ['after_fajr', 'after_zuhr', 'after_asr', 'after_maghrib', 'after_isha'] as const;
  return {
    day,
    // FIRST-NIGHT: ?new=quiet is an existing member with no actions today (not her first day).
    first_day: new URLSearchParams(window.location.search).get('new') !== 'quiet',
    tasks: [
      ...keys.map((k, i) => ({
        id: `salah-${k}`, title: ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'][i]!, anchor: anchors[i]!, at_time: null, must: false,
        goal_id: null, pillar: 'faith' as const, done: false, builtin: k,
      })),
      { id: 'n1', title: "Read 2 pages of Qur'an", anchor: 'after_fajr' as const, at_time: null, must: false, goal_id: 'g1', pillar: 'faith' as const, done: false },
      { id: 'n2', title: 'Walk 20 minutes', anchor: 'at_time' as const, at_time: '17:30', must: false, goal_id: 'g2', pillar: 'health' as const, done: false },
      { id: 'n3', title: 'Evening muhasabah', anchor: 'evening' as const, at_time: null, must: false, goal_id: 'g1', pillar: 'faith' as const, done: false },
    ],
  };
}

function missItems(): MissItem[] {
  // Yesterday and 9am on Lagos's clock, as the screen reads them: the UTC date is a day behind from midnight to 1am Lagos.
  const lagosToday = todayIn('Africa/Lagos');
  const base = { space_id: SPACE.id, owner_id: USER.id, day: addDays(lagosToday, -1), status: 'open' as const, note: null, submitted_at: null };
  const nineAm = Date.parse(`${lagosToday}T08:00:00Z`);
  return [
    { ...base, id: 'dev-reflection', member_id: USER.id, kind: 'reflection_note', due_at: new Date(nineAm).toISOString(), min_seconds: 300, amount_kobo: null, member: { first_name: 'Muheez', gender: 'brother' } },
    { ...base, id: 'dev-buddy', member_id: 'u1', kind: 'buddy_note', due_at: new Date(nineAm + 86_400_000).toISOString(), min_seconds: 120, amount_kobo: null, member: { first_name: 'Abdullah', gender: 'brother' } },
    { ...base, id: 'dev-donation', member_id: USER.id, kind: 'donation', due_at: new Date(Date.now() + 3 * 86_400_000).toISOString(), min_seconds: null, amount_kobo: 500000, member: { first_name: 'Muheez', gender: 'brother' } },
    // The note my buddy sent me, as I open it from Leave and grace.
    { ...base, id: 'dev-heard', owner_id: 'u1', member_id: USER.id, kind: 'buddy_note', due_at: new Date(nineAm).toISOString(), min_seconds: 120, amount_kobo: null, status: 'submitted' as const, file_id: 'dev-note', member: { first_name: 'Muheez', gender: 'brother' } },
  ];
}

/**
 * PRAYERS-APART: ?apart is a day from the start date: the server's prayers block, worked out from the sample as my_day
 * does (prayers apart, her own actions in the %). With ?apart&locked=prayer the day closed missed with the prayers left.
 */
function withPrayersApart(d: MyDay): MyDay {
  const params = new URLSearchParams(window.location.search);
  if (!params.has('apart')) return d;
  const prayers = d.tasks.filter((t) => t.builtin && t.builtin !== 'taraweeh');
  const own = d.tasks.filter((t) => !t.builtin);
  const excused = Boolean(d.excused);
  const left = excused ? [] : prayers.filter((t) => !t.done).map((t) => t.builtin as string);
  const block = { due: excused ? 0 : prayers.length, done: excused ? 0 : prayers.filter((t) => t.done).length, left,
    compulsory: !excused && !d.prayers_first && prayers.length > 0, own_total: own.length, own_done: own.filter((t) => t.done).length };
  // As the server sends it, for yesterday's app: an unticked compulsory prayer is a MUST (today's app ignores it).
  const tasks = d.tasks.map((t) => (t.builtin && block.compulsory && !t.done ? { ...t, must: true } : t));
  return { ...d, tasks, prayers: block };
}

export function TodayPreview() {
  const [client] = useState(() => {
    const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false, refetchInterval: false } } });
    // SAYS-OTHERWISE: ?apart, the prayers stand apart (a start date in the past).
    if (new URLSearchParams(window.location.search).has('apart')) qc.setQueryData(prayersApartKey(SPACE.id), '2026-01-01');
    const sampled = withPrayersApart(closedAsMissed(sample()));
    // PAUSE-PRAYERS: ?pausedall is a day inside a pause of every action: the five prayers are paused with them.
    const first = new URLSearchParams(window.location.search).has('pausedall')
      ? { ...sampled, tasks: [], set_aside: sampled.tasks.map(({ id, title, anchor, at_time, must, goal_id, pillar, builtin }) => ({ id, title, anchor, at_time, must, goal_id, pillar, builtin, why: 'paused' as const })) }
      : sampled;
    // DAY-ONE: ?closed is the same day once it has closed, a moment after the lock: nothing was asked of them.
    const closed = new URLSearchParams(window.location.search).has('closed') ? { status: 'no_tasks' as const, pct: 0 } : null;
    const plain = isNew() ? { ...first, result: closed, rules_first: noRules(), has_goals: !noRules(), tasks: [], family: null, yesterday: null, stats: { coins: 0, xp: 0, streak: 0, best_streak: 0 }, week: { on_track: 0, closed: 0 } } : first;
    // NEWCOMERS: ?practise, a sign-up whose first counted day is 1 January (the season's first day; four days on after it), with no family yet.
    const practise = new URLSearchParams(window.location.search).has('practise');
    const fourOn = new Date(`${plain.day}T12:00:00Z`);
    fourOn.setUTCDate(fourOn.getUTCDate() + 4);
    // ?firstday: the same newcomer on their first counted day (today): the usual words again by themselves.
    const firstToday = new URLSearchParams(window.location.search).has('firstday');
    const day = practise ? { ...plain, first_day: plain.day < '2026-12-31' ? '2027-01-01' : fourOn.toISOString().slice(0, 10), family: null, yesterday: null, stats: { coins: 0, xp: 0, streak: 0, best_streak: 0 }, week: { on_track: 0, closed: 0 } }
      : firstToday ? { ...plain, first_day: plain.day, family: null, yesterday: { status: 'no_tasks' as const, pct: 0 }, stats: { coins: 0, xp: 0, streak: 0, best_streak: 0 }, week: { on_track: 0, closed: 0 } } : plain;
    qc.setQueryData(myDayKey(SPACE.id, USER.id), day);
    // SPACES-EXIT: one group, so nothing to switch. /dev/today?groups is someone in two: the name under the date switches.
    const two = new URLSearchParams(window.location.search).has('groups');
    qc.setQueryData(mySpacesKey(USER.id), [SPACE, ...(two ? [{ id: 'dev-2', slug: 'ramadan', name: 'Ramadan Circle', role: 'member' }] : [])]);
    // GOAL-REF: daily targets, seeded so the preview asks Supabase nothing: three under a moved member's actions
    // (?moved), none otherwise.
    qc.setQueryData(taskTargetsKey(day.tasks.filter((t) => !t.builtin).map((t) => t.id)),
      new URLSearchParams(window.location.search).has('moved')
        ? new Map([['m1', '100 times'], ['m5', '10 pages'], ['m6', '2 litres']]) : new Map<string, string>());
    // SALAH-LOC: the sample member has no saved location (no request is made for it). PRAYER-STILL: ?located gives them one
    // (made up, near Lagos), and ?located=late brings it 1.5 seconds after the page opens, as when Today is opened from
    // another page first.
    const located = new URLSearchParams(window.location.search).get('located');
    if (located === 'late') {
      void qc.fetchQuery({ queryKey: prayerLocationKey(USER.id), queryFn: () => new Promise((done) => { window.setTimeout(() => done(DEV_LOCATION), 1500); }) });
    } else qc.setQueryData(prayerLocationKey(USER.id), located === null ? null : DEV_LOCATION);
    // SALAH-ALERTS (Reviewer #830 28 Dec 17:12): the flag is seeded like everything else, so nobody signed out asks for it (a 401).
    // Off, or on with ?salah=on.
    qc.setQueryData(salahFlagKey(SPACE.id), new URLSearchParams(window.location.search).get('salah') === 'on');
    // With the card drawn (?salah=on, off or blocked), no topic is turned off: it asks for none.
    qc.setQueryData(notificationSettingsKey(USER.id), new Set<string>());
    // AP-04: Today's other cards, seeded so the preview asks Supabase nothing. Each value draws the
    // same Today as no answer at all (the belt from the day's XP, no fee, welcome or family cards, no
    // week card, no evening reminder). Unseeded, they query with "dev-space" (not a uuid: 400) or as
    // anon (401), and those console errors fail e2e/weekly-story.spec.ts against a fast database.
    qc.setQueryData(myBeltKey(SPACE.id, USER.id), { belt: beltFor(day.stats.xp).belt.name.toLowerCase() as BeltKey, unseen: null } satisfies MyBelt);
    // B-01: ?cantload=membership leaves the membership unread instead, for Today's "We couldn't load your membership".
    if (new URLSearchParams(window.location.search).get('cantload') !== 'membership') qc.setQueryData(membershipKey(SPACE.id, USER.id), (new URLSearchParams(window.location.search).has('trialend') ? {
      // FEE-WORDS: ?trialend is the last days of the 10; ?trialended is the 10 days over, unpaid.
      subscription: { id: 'sub-1', status: 'trialing', trial_ends_at: `${new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10)}T22:00:00Z`, current_period_end: null, next_charge_at: null },
      plan: { amount_kobo: 500000, currency: 'NGN', interval_months: 1, trial_days: 10 }, card: null, payments: [] }
      : new URLSearchParams(window.location.search).has('trialended') ? {
      subscription: { id: 'sub-1', status: 'past_due', trial_ends_at: new Date(Date.now() - 86_400_000).toISOString(), current_period_end: null, next_charge_at: null,
                      grace_ends_at: `${new Date(Date.now() + 4 * 86_400_000).toISOString().slice(0, 10)}T22:00:00Z` },
      plan: { amount_kobo: 500000, currency: 'NGN', interval_months: 1, trial_days: 10 }, card: null, payments: [] }
      : new URLSearchParams(window.location.search).has('feedue') ? {
      subscription: { id: 'sub-1', status: 'past_due', trial_ends_at: null, current_period_end: new Date(Date.now() - 2 * 86_400_000).toISOString(),
                      next_charge_at: null, grace_ends_at: `${new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10)}T22:00:00Z` },
      plan: { amount_kobo: 500000, currency: 'NGN', interval_months: 1, trial_days: 10 }, card: null, payments: [] }
      : { subscription: null, plan: null, card: null, payments: [] }) as Membership);
    qc.setQueryData(onboardingKey(SPACE.id, USER.id), { step: noRules() ? 3 : 6, focus: [], blockers: [], completed_at: noRules() ? null : '2026-03-02T09:00:00Z' } satisfies Onboarding);
    qc.setQueryData(familySpaceKey(SPACE.id, USER.id), null);
    qc.setQueryData(['weekly-story', SPACE.id, USER.id], null);
    // FIRST-MONTH: ?first=YYYY-MM-DD is the member's first counted day, with a five-day recap of the month under review
    // (open ?date= in its last 3 days or the first 3 of the next).
    const firstDay = new URLSearchParams(window.location.search).get('first');
    qc.setQueryData(['my-first-day', SPACE.id, USER.id], firstDay);
    // Without it there's no recap: from a month's last three days the page would ask the real server for one.
    const reviewing = reviewMonthFor(day.day);
    if (reviewing) qc.setQueryData(monthRecapKey(SPACE.id, USER.id, reviewing), !firstDay ? null : { month: reviewing, ready: day.day > reviewing.slice(0, 8) + '28', days_on_track: 5, days_counted: 5, perfect_days: 5, goals: [], review: null });
    qc.setQueryData(['journal-closed', SPACE.id, USER.id, day.day], !new URLSearchParams(window.location.search).has('at'));
    if (isNew() || new URLSearchParams(window.location.search).has('locked')) qc.setQueryData(['my-tomorrow', SPACE.id, USER.id], tomorrowSample());
    // G-20: the bell and /dev/today/notifications.
    const ago = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
    const note = (id: string, kind: string, title: string, h: number, read = false, body = title, url = '/today') => ({
      id, kind, title, body, url, read_at: read ? ago(0) : null, send_after: ago(h),
    });
    qc.setQueryData(['inbox', USER.id], [
      // N-22: titles and bodies as the server writes them.
      note('n0', 'deadline', 'Your reflection is due', 0.1, false, '5 minutes on yesterday. Due 9am.', '/today/item/dev-reflection'),
      note('n1', 'last_call', 'One hour to the lock', 0.2, false, '2 more and today counts.'),
      note('n2', 'nudge', "You're at 40% today. One more action?", 1),
      note('n3', 'morning', 'Your plan for today: 4 actions.', 3, true),
      note('n4', 'morning', 'Your plan for today: 4 actions.', 26, true),
      note('n5', 'nudge', "You're at 40% today. One more action?", 28),
      note('n6', 'deadline', 'Your voice note is due by 9am.', 30, true),
      note('n7', 'system', 'Welcome to WMT. Your first 10 days start now.', 80, true),
    ]);
    qc.setQueryData(['inbox-unread', USER.id], 3);
    // D-18: Close your day's past entries, buddy share and gratitude streak.
    // ?long: real-world long content (a pasted link, a long action, a long name), for the no-sideways-scroll check.
    const long = new URLSearchParams(window.location.search).has('long');
    const today = new Date().toISOString().slice(0, 10);
    const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
    const past: PastEntry[] = [
      { id: 'j1', day: daysAgo(1), mood: 4,
        gratitude: long ? 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLx0sYbCqOb8TBPRdmBHs5Iftvv9TPboYG&index=12' : 'Praying Fajr with my father.',
        reflection: long ? 'Alhamdulillahirabbilalameen'.repeat(4) : null, voice_file_id: 'dev-voice',
        prompt: 'Where did I feel closest to Allaah today?', share_with: ['buddy'], voice: { duration_seconds: 48 } },
      { id: 'j2', day: daysAgo(2), mood: 2, gratitude: 'A quiet evening.', reflection: 'I delayed Asr again. Tomorrow: wudu at the adhan.',
        voice_file_id: null, prompt: 'What did I delay today, and why?', share_with: ['family', 'mentor'], voice: null },
      { id: 'j3', day: daysAgo(3), mood: 5, gratitude: 'Rain.', reflection: 'Good, focused day.', voice_file_id: null, prompt: null,
        share_with: [], voice: null },
    ];
    qc.setQueryData(pastEntriesKey(SPACE.id, USER.id, `${today.slice(0, 7)}-01`), past.filter((e) => e.day.slice(0, 7) === today.slice(0, 7)));
    qc.setQueryData(['gratitude-streak', SPACE.id, USER.id], 3);
    qc.setQueryData(['has-mentor', SPACE.id, USER.id], true);
    qc.setQueryData(['tomorrow-actions', SPACE.id], [
      { title: 'Fajr', anchor: 'after_fajr', at_time: null, must: false },
      { title: long ? 'Read Surah Al-Kahf (Juz 15–16) with tafsir before Jumu’ah, then call my parents' : '90-minute deep work', anchor: 'at_time', at_time: '09:00:00', must: true },
    ]);
    // ?missed=both: my own day too, both notes due tomorrow. ?overdue=buddy: theirs is the overdue one, for two days ago.
    const how = new URLSearchParams(window.location.search);
    const both = how.get('missed') === 'both', theirs = how.get('overdue') === 'buddy';
    const items = missItems().map((i) => i.id === 'dev-reflection' && both ? { ...i, due_at: new Date(Date.parse(i.due_at) + 86_400_000).toISOString() }
      : i.id === 'dev-buddy' && theirs ? { ...i, day: new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10), due_at: new Date(Date.parse(i.due_at) - 2 * 86_400_000).toISOString() } : i);
    // MY-BUDDY: ?heard is a voice note from my buddy, waiting to be heard.
    qc.setQueryData(buddyNoteForMeKey(SPACE.id, USER.id), new URLSearchParams(window.location.search).has('heard') ? items.find((i) => i.id === 'dev-heard') ?? null : null);
    // NOTES-ON-WHATSAPP: the Space takes notes on WhatsApp (as WMT does); ?nowhatsapp is a Space that doesn't. ?waiting is my
    // own note, said sent on WhatsApp and waiting for an admin to check it.
    qc.setQueryData(['miss-notes-whatsapp', SPACE.id], !how.has('nowhatsapp'));
    for (const plain of items) {
      const item = how.has('waiting') && plain.id === 'dev-reflection'
        ? { ...plain, status: 'submitted' as const, submitted_via: 'whatsapp' as const, submitted_at: new Date(Date.now() - 40 * 60_000).toISOString() } : plain;
      qc.setQueryData(['miss-item', item.id], item);
      // AP-04: no request for more time yet. Without this the donation screen asks Supabase about
      // "dev-donation" (not a uuid), gets a 400, and the console error fails e2e/donations.spec.ts.
      qc.setQueryData(myExtensionKey(item.id), null);
    }
    qc.setQueryData(['file-link', 'dev-note'], 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=');
    const params = new URLSearchParams(window.location.search);
    // B-01: ?cantload (no value) leaves the missed-day items unread, so the sample shows Today's "We couldn't load your missed days".
    if (params.get('cantload') !== '') qc.setQueryData(
      missItemsKey(SPACE.id, USER.id),
      // B-02: ?due is my own missed day, with the voice note due tomorrow at 9am.
      params.has('due') ? items.filter((i) => i.id === 'dev-reflection').map((i) => ({ ...i, due_at: new Date(Date.parse(i.due_at) + 86_400_000).toISOString() }))
        : params.has('overdue') ? items.filter((i) => i.id === (theirs ? 'dev-buddy' : 'dev-reflection')) : params.has('missed') ? items.filter((i) => i.id === 'dev-buddy' || (both && i.id === 'dev-reflection')) : [],
    );
    // OVERDUE-UX: what the server says blocks ticking. ?overdue is the voice note above; ?fee is the
    // membership fee past its grace (a build with no payments address says so, with no button).
    const reflection = items.find((i) => i.id === (theirs ? 'dev-buddy' : 'dev-reflection'));
    const owed: OverdueItem[] = params.has('overdue') && reflection
        ? [{ id: reflection.id, kind: reflection.kind, day: reflection.day, due_at: reflection.due_at, status: 'open', submitted_via: null, note: null, amount_kobo: null, member_first_name: theirs ? 'Abdullah' : null, after_trial: null }]
        : params.has('fee')
          ? [{ id: 'dev-fee', kind: 'membership_fee', day: reflection?.day ?? '', due_at: new Date(Date.now() - 2 * 86_400_000).toISOString(), status: 'open', submitted_via: null, note: null, amount_kobo: 500000, member_first_name: null, after_trial: false }]
          : [];
    qc.setQueryData(overdueKey(SPACE.id, USER.id), owed);
    // D-21: ?slept offers "I slept off" on the missed-day card (with ?overdue); the reopened day is at
    // /dev/today/slept-off/<yesterday>. Without ?slept the Space has it off, so nothing else changes.
    const missedDay = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    qc.setQueryData(sleptOffKey(SPACE.id), {
      enabled: params.has('slept'), month: `${missedDay.slice(0, 7)}-01`, available: true, used: null,
    } satisfies SleptOffState);
    qc.setQueryData(sleptOffDayKey(SPACE.id, missedDay), {
      day: missedDay, open_until: new Date(Date.parse(`${new Date().toISOString().slice(0, 10)}T22:00:00Z`)).toISOString(), open: true,
      status: 'missed', pct: 40, standard_pct: 80,
      tasks: [
        { id: 'r1', title: 'Pray Fajr on time', must: true, builtin: null, done: true },
        { id: 'r2', title: "Read 2 pages of Qur'an", must: false, builtin: null, done: true },
        { id: 'r3', title: 'Morning adhkar', must: false, builtin: null, done: false },
        { id: 'r4', title: '90-minute deep work', must: true, builtin: null, done: false },
        { id: 'r5', title: 'Evening muhasabah', must: false, builtin: null, done: false },
      ],
    } satisfies SleptOffDay);
    seedMissedDay(qc, SPACE.id, params); // MISSED-DAY-PAGE
    // M-28: any other day at /dev/today/slept-off/<day> isn't open, as the server says for a closed day.
    const asked = /\/slept-off\/(\d{4}-\d{2}-\d{2})/.exec(window.location.pathname)?.[1];
    if (asked && asked !== missedDay) qc.setQueryData(sleptOffDayKey(SPACE.id, asked), null);
    qc.setQueryData(profileKey(USER.id), {
      id: 'me', first_name: 'Muheez', gender: new URLSearchParams(window.location.search).has('sister') ? 'sister' : 'brother', time_zone: 'Africa/Lagos', family_visibility_at: null,
      ...(new URLSearchParams(window.location.search).has('nocity')
        ? { prayer_city: null, prayer_country: null, prayer_method: null }
        : { prayer_city: params.get('prayer') === 'lost' ? 'Lagoss' : 'Lagos', prayer_country: 'Nigeria', prayer_method: 3 }),
      deletion_requested_at: null, created_at: '2026-03-02T09:00:00Z',
    });
    // PLACE-NOT-FOUND: ?prayer=lost, a misspelt city that the prayer-times service doesn't know (a 400, as for a city it
    // can't find). Only the preview's own fetch of times is answered here.
    if (params.get('prayer') === 'lost') {
      const real = window.fetch.bind(window);
      window.fetch = (input, init) => (String(input instanceof Request ? input.url : input).includes('aladhan.com')
        ? Promise.resolve(Response.json({ code: 400, status: 'BAD_REQUEST', data: 'Unable to find the city.' }, { status: 400 }))
        : real(input, init));
    }
    return qc;
  });
  const [coach] = useState(() => {
    const state = new URLSearchParams(window.location.search).get('coach');
    if (!state) return null;
    const made = pretend(state);
    void made.state().then((now) => client.setQueryData(coachKey(USER.id), now));
    return made;
  });
  return (
    <QueryClientProvider client={client}>
      <AuthContext.Provider value={{ status: 'signed-in', user: USER }}>
        <SpaceContext.Provider value={SPACE}>
          {coach ? <CoachApiContext.Provider value={coach}><AppShell /></CoachApiContext.Provider> : (
            <div data-wmt-app-main="" style={{ maxWidth: 600, margin: '0 auto' }}>
              <Outlet />
            </div>
          )}
        </SpaceContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>
  );
}
