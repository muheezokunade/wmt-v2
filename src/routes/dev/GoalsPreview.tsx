import { prayersApartKey } from '../../lib/prayersApartDay';
import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Outlet } from 'react-router-dom';
import { SpaceContext } from '../../app/space';
import { AuthContext } from '../../lib/auth';
import { planningYear, shareCardsKey, yearGoalsKey } from '../../lib/shareCards';
import { SAMPLE_CARDS, askedForCards } from './shareCardSamples';
import { goalProgressKey, goalsKey, goalsWithActions, isoDate, tomorrowOf, monthEnd, monthStart, nextMonthStart, type Goal, type TaskRow } from '../../lib/goals';
import { weeklyReviewKey, type WeeklyReview } from '../../lib/weeklyReview';
import { coachKey, type CoachState } from '../../lib/coach';
import { WithCoach } from './CoachPreview';
import { profileKey } from '../../lib/you';
import { myActionRequestsKey, type MyActionRequest } from '../../lib/actionRequests';
import { firstDayKey, monthRecapKey, type MonthRecap } from '../../lib/monthReview';
import { STARTER_PLAN } from '../../lib/starterPlan';

/**
 * /dev/goals: the D-01 screens with sample data and no sign-in, to check them against the canvas
 * (Goals, GoalEditor, PlanMonth). Nothing here talks to Supabase. The real screens are child
 * routes: /dev/goals (?progress for part way through the month), /dev/goals/new, /dev/goals/g1/edit, /dev/goals/plan.
 * G-WR: ?weekly=open, done or closed shows the weekly review (card and /dev/goals/week) as if the Space had it on.
 * CHANGE-REQUEST: /dev/goals/g1/change/a2 asks to change an action; ?requests adds a waiting and a not-approved one.
 * FIRST-MONTH: ?first=YYYY-MM-DD is the member's first counted day (else 2 March, a long-time member); ?newcomer has the
 * starter goals with five days ticked, and /dev/goals/review/YYYY-MM-01 is that month's review.
 * MOVED-ACTIONS: ?moved is a made-up member moved on the 15th: her actions end on the month's last day, as the move
 * left them, and one was changed on the 21st. They go through the same step as the real loader (goalsWithActions).
 * COACH: ?coach shows "Plan with me" as if the coach were open; ?coach=<a state of /dev/coach> has the coach itself, and its button.
 * GOAL-STEPS: /dev/goals/steps/new and /dev/goals/steps/g5/edit are the three steps; ?steps adds g5, a goal with a plan.
 * GOAL-WINDOW-OWNER: ?open, goal setting is open in the middle of the month.
 * GOAL-SAVED: ?ahead=2 has two goals saved for next month; ?none has none this month.
 * BIG-NUMBERS: ?big gives the first two goals large targets, part way there; the walk's tick counts as 10,000 steps.
 */
const SPACE = { id: 'dev-space', slug: 'wmt', name: 'We Move Tomorrow', role: 'member' as const };
const USER = { id: 'dev-user', email: 'member@example.test' };

function sampleGoals(month: string): Goal[] {
  return [
    {
      id: 'g1', month, pillar: 'faith', title: 'Pray all five on time', why: 'I want my day built around salah, not squeezed in.',
      target_value: 150, target_unit: 'prayers on time', position: 0, dropped_from: null,
      actions: [
        { id: 'a1', title: 'Pray Fajr on time', schedule: 'daily', days: null, anchor: 'at_time', at_time: '05:24', must: true },
        { id: 'a2', title: "Read 2 pages of Qur'an", schedule: 'daily', days: null, anchor: 'after_fajr', at_time: null, must: false },
        { id: 'a3', title: 'Evening muhasabah', schedule: 'daily', days: null, anchor: 'at_time', at_time: '21:30', must: false },
      ],
    },
    {
      id: 'g2', month, pillar: 'health', title: 'Walk 8,000 steps a day', why: null,
      target_value: 30, target_unit: 'days', position: 1, dropped_from: null,
      actions: [{ id: 'a4', title: 'Walk after Asr', schedule: 'daily', days: null, anchor: 'after_asr', at_time: null, must: false }],
    },
    {
      id: 'g3', month, pillar: 'learning', title: 'Finish the Arabic course', why: null,
      target_value: 12, target_unit: 'lessons', position: 2, dropped_from: null,
      actions: [{ id: 'a5', title: 'One lesson', schedule: 'days', days: [1, 3, 5], anchor: 'evening', at_time: null, must: false }],
    },
    {
      id: 'g4', month, pillar: 'work', title: 'Ship the new website', why: null,
      target_value: 1, target_unit: 'launch', position: 3, dropped_from: null,
      actions: [{ id: 'a6', title: 'Two hours of deep work', schedule: 'weekdays', days: null, anchor: 'morning', at_time: null, must: true }],
    },
  ];
}

/** MOVED-ACTIONS: a moved member's goals, from the rows the database would give. */
function movedGoals(month: string): Goal[] {
  const day = (d: number) => `${month.slice(0, 8)}${String(d).padStart(2, '0')}`;
  const end = monthEnd(month);
  const row = (id: string, goal: string, title: string, from: string, to: string | null, rest: Partial<TaskRow> = {}): TaskRow => ({
    id, goal_id: goal, series_id: `s-${id.replace(/-new$/, '')}`, title, schedule: 'daily', days: null, anchor: 'any_time', at_time: null,
    must: false, amount: 1, target: null, effective_from: from, effective_to: to, ...rest,
  });
  const goals: Array<Omit<Goal, 'actions'>> = [
    { id: 'g1', month, pillar: 'faith', title: 'Pray all five on time', why: 'I want my day built around salah, not squeezed in.',
      target_value: 29, target_unit: 'actions', position: 0, dropped_from: null },
    { id: 'g2', month, pillar: 'health', title: 'Walk 8,000 steps a day', why: null,
      target_value: 17, target_unit: 'days', position: 1, dropped_from: null },
  ];
  const tasks = [
    row('a1', 'g1', 'Pray Fajr on time', day(15), end, { anchor: 'at_time', at_time: '05:24:00', must: true }),
    row('a2', 'g1', "Read 2 pages of Qur'an", day(15), end, { anchor: 'after_fajr' }),
    row('a3', 'g1', 'Evening muhasabah', day(15), end, { anchor: 'at_time', at_time: '21:30:00' }),
    row('a4', 'g2', 'Walk after Asr', day(15), day(20), { anchor: 'after_asr' }),
    row('a4-new', 'g2', 'Walk after Asr', day(21), null, { anchor: 'after_asr', schedule: 'weekdays' }),
  ];
  return goalsWithActions(goals, tasks, new Set());
}

/** GOAL-STEPS, ?steps: a goal with a plan, from the rows the database would give. It began on the 4th; one action is done by the 9th. */
function plannedGoal(month: string): Goal {
  const day = (d: number) => `${month.slice(0, 8)}${String(d).padStart(2, '0')}`;
  const row = (step: number, title: string, target: string, from: string, to: string | null, for_days: number | null, after: number | null, rest: Partial<TaskRow> = {}): TaskRow => ({
    id: `p${step}`, goal_id: 'g5', series_id: `ps${step}`, title, schedule: 'daily', days: null, anchor: 'any_time', at_time: null, must: false, amount: 1, target,
    effective_from: from, effective_to: to, step, for_days, after_series: after === null ? null : `ps${after}`, ...rest,
  });
  return goalsWithActions([{ id: 'g5', month, pillar: 'work', title: 'Build and test my new product', why: null, target_value: 48, target_unit: 'actions', target_auto: true, position: 4, dropped_from: null }], [
    row(1, 'Market research', '2 hours', day(4), day(8), 5, null),
    row(2, 'Build the prototype', '2 hours', day(9), day(18), 10, 1, { must: true }),
    row(3, 'Test it with one person', '1 hour', day(19), day(25), 5, 2, { schedule: 'weekdays' }),
    row(4, 'Read about business', '10 pages', day(4), null, null, null, { anchor: 'after_fajr' }),
  ].slice(0, new URLSearchParams(window.location.search).get('steps') === 'few' ? 3 : 4), new Set())[0]!; // ?steps=few: every action has its own days
}

/** CHANGE-REQUEST: a waiting change to "Read 2 pages", and a delete of the walk that wasn't approved. */
function sampleRequests(): MyActionRequest[] {
  const base = { has_photo: false, effective_from: null, created_at: new Date().toISOString() };
  const read = { title: "Read 2 pages of Qur'an", schedule: 'daily' as const, days: null, anchor: 'after_fajr' as const, at_time: null, must: false, amount: 1, target: null };
  const walk = { title: 'Walk after Asr', schedule: 'daily' as const, days: null, anchor: 'after_asr' as const, at_time: null, must: false, amount: 1, target: null };
  return [
    { ...base, id: 'r1', kind: 'edit', task_id: 'a2', series_id: 's2', goal_id: 'g1', before: read,
      after: { ...read, schedule: 'days', days: [1, 3, 5], anchor: 'evening' }, status: 'waiting',
      reason: 'My new shift starts at 6am on Mondays, Wednesdays and Fridays.', note: null, decided_at: null },
    { ...base, id: 'r2', kind: 'delete', task_id: 'a4', series_id: 's4', goal_id: 'g2', before: walk, after: null, status: 'not_approved',
      reason: 'It is too hot to walk outside in the afternoons now.', note: 'Try a walk after Isha instead; it is cooler.',
      decided_at: new Date().toISOString() },
  ];
}

/** G-WR: a sample week for the weekly review: open (Sunday), done (saved) or closed (mid-week). */
function sampleWeek(today: Date, state: string): WeeklyReview {
  const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - ((today.getDay() + 6) % 7));
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
  return {
    enabled: true, open: state !== 'closed', week: iso(monday), opens_on: iso(sunday), closes_at: `${iso(sunday)}T22:00:00Z`,
    goals: [
      { id: 'g1', title: 'Pray all five on time', pillar: 'faith', planned: 7, done: 6, pct: 86, aim: null, next_aim: null },
      { id: 'g2', title: 'Walk 8,000 steps a day', pillar: 'health', planned: 6, done: 3, pct: 50, aim: 4, next_aim: state === 'done' ? 4 : null },
      { id: 'g3', title: 'Finish the Arabic course', pillar: 'learning', planned: 3, done: 2, pct: 67, aim: null, next_aim: null },
      { id: 'g4', title: 'Ship the new website', pillar: 'work', planned: 5, done: 5, pct: 100, aim: null, next_aim: null },
    ],
    review: state === 'done' ? { aims: [{ goal_id: 'g2', days: 4 }], reflection: 'Walk after Asr, not after Isha.', saved_at: new Date().toISOString() } : null,
  };
}

export function GoalsPreview() {
  const [client] = useState(() => {
    const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
    // SAYS-OTHERWISE: ?apart, the prayers stand apart (a start date in the past).
    if (new URLSearchParams(window.location.search).has('apart')) qc.setQueryData(prayersApartKey(SPACE.id), '2026-01-01');
    const today = new Date();
    const moved = new URLSearchParams(window.location.search).has('moved');
    const big = new URLSearchParams(window.location.search).has('big');
    qc.setQueryData(goalsKey(SPACE.id, USER.id, monthStart(today)), moved ? movedGoals(monthStart(today)) : sampleGoals(monthStart(today)).map((g) =>
      !big ? g : g.id === 'g1' ? { ...g, title: 'Save for the house', pillar: 'work' as const, target_value: 100_000_000, target_unit: 'naira saved' }
        : g.id === 'g2' ? { ...g, title: 'Walk 10,000 steps a day', target_value: 300_000, target_unit: 'steps', actions: g.actions.map((a) => ({ ...a, amount: 10_000 })) } : g));
    if (new URLSearchParams(window.location.search).has('steps')) qc.setQueryData<Goal[]>(goalsKey(SPACE.id, USER.id, monthStart(today)), (all) => [plannedGoal(monthStart(today)), ...(all ?? [])]);
    // GOAL-WINDOW-OWNER: ?open, the owner has opened goal setting for two days.
    qc.setQueryData(['goal-opening', SPACE.id, USER.id], new URLSearchParams(window.location.search).has('open')
      ? { until: new Date(today.getFullYear(), today.getMonth(), today.getDate() + 2, 21).toISOString(), month: monthStart(today), starts: isoDate(tomorrowOf(today)) } : null);
    // EXCUSED-2: ?sister shows the "Excused-days action" switch in the action editor.
    qc.setQueryData(profileKey(USER.id), {
      id: USER.id, first_name: 'Muheez', gender: new URLSearchParams(window.location.search).has('sister') ? 'sister' : 'brother',
      time_zone: 'Africa/Lagos', family_visibility_at: null, deletion_requested_at: null, created_at: '2026-03-02T09:00:00Z',
    });
    // GOAL-SAVED: ?ahead=2, two goals already saved for next month (on the month's last day they show on Goals); ?none, none this month.
    const search = new URLSearchParams(window.location.search);
    qc.setQueryData(goalsKey(SPACE.id, USER.id, nextMonthStart(today)), sampleGoals(nextMonthStart(today)).slice(1, 1 + Number(search.get('ahead') ?? 0)).map((g) => ({ ...g, id: `n-${g.id}` })));
    if (search.has('none')) qc.setQueryData(goalsKey(SPACE.id, USER.id, monthStart(today)), []);
    if (new URLSearchParams(window.location.search).has('coach')) qc.setQueryData(coachKey(USER.id), { open: true, agreed: null, full: false, session: null } satisfies CoachState);
    qc.setQueryData(myActionRequestsKey(SPACE.id), new URLSearchParams(window.location.search).has('requests') ? sampleRequests() : []);
    // ?progress: part way through the month, so the rings and the bar have something to show. Without it, nothing ticked yet.
    const partWay = new URLSearchParams(window.location.search).has('progress');
    qc.setQueryData(goalProgressKey(SPACE.id, USER.id, monthStart(today)), new Map<string, number>(big ? [['g1', 31_000_000], ['g2', 180_000]] : moved ? [['g1', 18], ['g2', 6]] : partWay ? [['g1', 117], ['g2', 16], ['g3', 5], ['g4', 0]] : []));
    qc.setQueryData(['goal-months', SPACE.id, USER.id, monthStart(today)], []);
    // CARD-02, ?cards: the new share cards on, with this year's goals written, or none yet (?cards=new).
    if (askedForCards()) {
      qc.setQueryData(shareCardsKey(SPACE.id, USER.id), SAMPLE_CARDS);
      qc.setQueryData(goalProgressKey(SPACE.id, USER.id, monthStart(today)), new Map([['g1', 150], ['g2', 30], ['g3', 5], ['g4', 1]]));
      qc.setQueryData(yearGoalsKey(SPACE.id, USER.id, planningYear(today)), new URLSearchParams(window.location.search).get('cards') === 'new' ? [] : [
        { title: 'Finish the Qur’an twice', pillar: 'faith' }, { title: 'Walk 6,000 steps every day', pillar: 'health' }, { title: 'Learn data analysis', pillar: 'learning' },
      ]);
    } else {
      qc.setQueryData(shareCardsKey(SPACE.id, USER.id), { on: false, worship_hidden: false });
      // Design 2: with the cards off the year's goals still show (?year=new for none written yet).
      qc.setQueryData(yearGoalsKey(SPACE.id, USER.id, planningYear(today)), new URLSearchParams(window.location.search).get('year') === 'new' ? [] : [
        { title: 'Finish the Qur’an twice', pillar: 'faith' }, { title: 'Walk 6,000 steps every day', pillar: 'health' }, { title: 'Read 12 books', pillar: 'learning' },
      ]);
    }
    // FIRST-MONTH: the member's first counted day, and ?newcomer's starter goals after five perfect days.
    const params = new URLSearchParams(window.location.search);
    qc.setQueryData(firstDayKey(SPACE.id, USER.id), params.get('first') ?? '2026-03-02');
    if (params.has('newcomer')) {
      const month = monthStart(today);
      const starter = STARTER_PLAN.slice(0, 3).map((a, i): Goal => ({ ...a.goal, id: `s${i}`, month, position: i, dropped_from: null,
        actions: a.goal.actions.map((x, j) => ({ ...x, id: `s${i}a${j}` })) } as Goal));
      const done = [10, 5, 5];
      qc.setQueryData(goalsKey(SPACE.id, USER.id, month), starter);
      qc.setQueryData(goalProgressKey(SPACE.id, USER.id, month), new Map(starter.map((g, i) => [g.id, done[i]!])));
      qc.setQueryData(monthRecapKey(SPACE.id, USER.id, month), {
        month, ready: true, days_on_track: 5, days_counted: 5, perfect_days: 5, review: null,
        goals: starter.map((g, i) => ({ id: g.id, title: g.title, pillar: g.pillar, target: g.target_value, unit: g.target_unit, progress: done[i]!,
          pct: Math.round((done[i]! * 100) / g.target_value), hit: false })),
      } satisfies MonthRecap);
    }
    const weekly = new URLSearchParams(window.location.search).get('weekly');
    qc.setQueryData(weeklyReviewKey(SPACE.id, USER.id), weekly ? sampleWeek(today, weekly) : { enabled: false });
    return qc;
  });
  return (
    <QueryClientProvider client={client}>
      <AuthContext.Provider value={{ status: 'signed-in', user: USER }}>
        <SpaceContext.Provider value={SPACE}>
          <WithCoach client={client} user={USER.id} bar>
            <div data-wmt-app-main="" style={{ maxWidth: 600, margin: '0 auto' }}>
              <Outlet />
            </div>
          </WithCoach>
        </SpaceContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>
  );
}
