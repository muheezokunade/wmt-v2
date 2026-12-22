import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Outlet } from 'react-router-dom';
import { SpaceContext } from '../../app/space';
import { AuthContext } from '../../lib/auth';
import { planningYear, shareCardsKey, yearGoalsKey } from '../../lib/shareCards';
import { SAMPLE_CARDS, askedForCards } from './shareCardSamples';
import { goalProgressKey, goalsKey, monthStart, nextMonthStart, type Goal } from '../../lib/goals';
import { weeklyReviewKey, type WeeklyReview } from '../../lib/weeklyReview';
import { profileKey } from '../../lib/you';
import { myActionRequestsKey, type MyActionRequest } from '../../lib/actionRequests';

/**
 * /dev/goals: the D-01 screens with sample data and no sign-in, to check them against the canvas
 * (Goals, GoalEditor, PlanMonth). Nothing here talks to Supabase. The real screens are child
 * routes: /dev/goals (?progress for part way through the month), /dev/goals/new, /dev/goals/g1/edit, /dev/goals/plan.
 * G-WR: ?weekly=open, done or closed shows the weekly review (card and /dev/goals/week) as if the Space had it on.
 * CHANGE-REQUEST: /dev/goals/g1/change/a2 asks to change an action; ?requests adds a waiting and a not-approved one.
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
    const today = new Date();
    qc.setQueryData(goalsKey(SPACE.id, USER.id, monthStart(today)), sampleGoals(monthStart(today)));
    // EXCUSED-2: ?sister shows the "Excused-days action" switch in the action editor.
    qc.setQueryData(profileKey(USER.id), {
      id: USER.id, first_name: 'Muheez', gender: new URLSearchParams(window.location.search).has('sister') ? 'sister' : 'brother',
      time_zone: 'Africa/Lagos', family_visibility_at: null, deletion_requested_at: null, created_at: '2026-03-02T09:00:00Z',
    });
    qc.setQueryData(goalsKey(SPACE.id, USER.id, nextMonthStart(today)), []);
    qc.setQueryData(myActionRequestsKey(SPACE.id), new URLSearchParams(window.location.search).has('requests') ? sampleRequests() : []);
    // ?progress: part way through the month, so the rings and the bar have something to show. Without it, nothing ticked yet.
    const partWay = new URLSearchParams(window.location.search).has('progress');
    qc.setQueryData(goalProgressKey(SPACE.id, USER.id, monthStart(today)), new Map<string, number>(partWay ? [['g1', 117], ['g2', 16], ['g3', 5], ['g4', 0]] : []));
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
        { title: 'Finish the Qur’an twice', pillar: 'faith' }, { title: 'Walk 6,000 steps every day', pillar: 'health' },
      ]);
    }
    const weekly = new URLSearchParams(window.location.search).get('weekly');
    qc.setQueryData(weeklyReviewKey(SPACE.id, USER.id), weekly ? sampleWeek(today, weekly) : { enabled: false });
    return qc;
  });
  return (
    <QueryClientProvider client={client}>
      <AuthContext.Provider value={{ status: 'signed-in', user: USER }}>
        <SpaceContext.Provider value={SPACE}>
          <div data-wmt-app-main="" style={{ maxWidth: 600, margin: '0 auto' }}>
            <Outlet />
          </div>
        </SpaceContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>
  );
}
