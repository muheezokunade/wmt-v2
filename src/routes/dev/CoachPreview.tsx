import { useEffect, useState, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { AppShell } from '../../app/AppShell';
import { SpaceContext } from '../../app/space';
import { CoachDock } from '../../components/CoachDock';
import { BottomNav } from '../../components/ui';
import { AuthContext } from '../../lib/auth';
import { CoachApiContext, CoachError, coachKey, ReportError, type CoachApi, type CoachFailure, type CoachState, type CoachTurn } from '../../lib/coach';
import type { CoachPlan, CoachReply } from '../../lib/coachPlan';
import { useCoachPanel } from '../../lib/coachPanel';
import { COACH_VERSION } from '../../lib/coachWords';
import { pastLines } from '../../lib/coachPast';
import type { Sums } from '../../lib/coachSums';
import { goalsKey, monthStart, nextMonthStart, type Goal } from '../../lib/goals';
import { profileKey } from '../../lib/you';

/**
 * /dev/coach/:state: "Plan with me" with a made-up member and a pretend coach. Nothing here talks to Supabase or a model.
 * States: agree, start, chat, plan, busy (a plan beside what they already do), refer, refused (Anthropic wouldn't answer), stuck (our check refused two answers), distress, shut (said twice they're under 18), last, after (the end, with a plan already made), and what sending
 * then does: offline, server, past_changed (past3), slow, today, resting, off, ended. saved and stopped are reached by saving and by About, Stop.
 * COACH-PAST: past0 (the switch, off), past (on, with lines), past1 (on, not enough yet), past2 (the lines wouldn't load), past3 (a line changed before it was sent).
 * ?report has "This answer isn't right" (COACH-REPORT); ?report=offline can't send it.
 * ?sister has the "Skip on excused days" switch.
 */
const SPACE = { id: 'dev-space', slug: 'wmt', name: 'We Move Tomorrow', role: 'member' as const };
const USER = { id: 'dev-user', email: 'member@example.test' };

const PLAN: CoachPlan = {
  goal: 'Read more this month',
  why: 'I want my evenings back',
  pillar: 'learning',
  actions: [
    { title: 'Read for 10 minutes on the bus', reason: 'You said the bus to work is the one time nobody needs you.', schedule: 'weekdays', days: null, anchor: 'morning', at_time: null },
    { title: 'Put my phone in another room', reason: 'You said it eats your evenings. This makes room for the book.', schedule: 'daily', days: null, anchor: 'after_isha', at_time: null },
    { title: 'Write one line about what I read', reason: 'A small way to see it adding up.', schedule: 'days', days: [0, 3], anchor: 'evening', at_time: null },
  ],
};
const CHAT: CoachTurn[] = [
  { id: 't1', said: 'I want to read more. I work 8 to 6 and by night I’m too tired.', reply: { kind: 'ask', say: 'That’s a full day. Is there a quiet moment before work, or on the way there?', choices: ['On the bus', 'Before Fajr', 'Not really'] } },
  { id: 't2', said: 'On the bus. Nobody needs me.', reply: { kind: 'ask', say: 'Good, let’s use the bus. What usually gets in the way in the evenings?', choices: ['My phone', 'I’m tired', 'The children'] } },
];
const PLANNED: CoachTurn = { id: 't3', said: 'My phone, honestly.', reply: { kind: 'plan', say: 'Here’s a small start around the bus.', plan: PLAN } };
const TURNS: Record<string, CoachTurn[]> = {
  chat: CHAT, plan: [...CHAT, PLANNED], busy: [...CHAT, PLANNED],
  refer: [{ id: 'r1', said: 'If I miss Fajr because of night shifts, is it still valid when I pray it later?', reply: { kind: 'refer', about: 'religion' } }],
  distress: [{ id: 'd1', said: '…', reply: { kind: 'distress' } }],
  stuck: [{ id: 'k1', said: 'Plan reading, walking and calling my mother', reply: { kind: 'stuck' } }],
  refused: [{ id: 'f1', said: 'Something Anthropic wouldn’t answer.', reply: { kind: 'refer', about: 'refused' } }],
  last: CHAT,
  after: [...CHAT, PLANNED, { id: 't4', said: 'Is it haram to listen to music on the bus?', reply: { kind: 'refer', about: 'religion' } }],
};

const PAST = [
  { what: 'goal', title: 'Read every day', month: 'November', word: 'well' }, { what: 'goal', title: 'Walk after work', month: 'November', word: 'hard' },
  { what: 'goal', title: 'Read every day', month: null, word: 'mostly' }, { what: 'part', better: 'morning' }, { what: 'weekday', day: 5 },
];

/** GOAL-SIM 3: ?sums has the simulator's lines for the made-up goals (?sums=off: the switch, off). */
const made = (goal: string, title: string, recorded: number, projected: number, unit: string, basis: 'own' | 'plan' = 'own'): Sums['sums'][number] => ({ goal, title, day: `${monthStart(new Date()).slice(0, 7)}-02`, until: '2027-12-31', recorded, projected, unit, activity: 'general', basis });
const SUMS: Sums = { today: '2026-12-30', sums: [made('g1', 'Pray all five on time', 100, 1200, 'times'), made('g2', 'Walk every day', 440, 5400, 'minutes'), made('g3', 'Finish the Arabic course', 2, 120, 'lessons', 'plan')] };

function goal(id: string, month: string, title: string, pillar: Goal['pillar'], actions: string[]): Goal {
  return { id, month, title, pillar, why: null, target_value: 30, target_unit: 'days', position: 0, dropped_from: null,
    actions: actions.map((a, i) => ({ id: `${id}${i}`, title: a, schedule: 'daily', days: null, anchor: 'any_time', at_time: null, must: false })) };
}

/** Also for /dev/today?coach=<state>, where the button stands on a real page. */
export function pretend(state: string): CoachApi {
  const simulator = new URLSearchParams(window.location.search).get('sums');
  const reporting = new URLSearchParams(window.location.search).get('report');
  const wait = (ms = 700) => new Promise<void>((done) => { window.setTimeout(done, ms); });
  const session: CoachState['session'] = TURNS[state] ? { id: 'dev-session', month: nextMonthStart(new Date()), turns: TURNS[state]!, turns_left: state === 'last' || state === 'after' ? 0 : 8 - TURNS[state]!.length } : null;
  const breaks: Record<string, CoachFailure> = { offline: 'network', slow: 'slow', today: 'today', resting: 'resting', off: 'closed', server: 'server', ended: 'ended', past3: 'past_changed' };
  let sent = TURNS[state]?.length ?? 0;
  // ?button=off: they've turned the round button off. The pretend account keeps it from one preview to the next.
  let off = (new URLSearchParams(window.location.search).get('button') ?? sessionStorage.getItem('dev.coach-button')) === 'off';
  return {
    state: async () => ({ open: state !== 'closed' && state !== 'shut', shut: state === 'shut', agreed: state === 'agree' || state === 'full' || state === 'shut' ? null : COACH_VERSION, full: state === 'full', session, ...(reporting === null ? {} : { report: true }), ...(state.startsWith('past') ? { past: state !== 'past0', ...(simulator === null ? {} : { sums: simulator !== 'off' }) } : {}) }),
    report: async () => { await wait(300); if (reporting === 'offline') throw new ReportError('network'); return 'sent'; },
    setPast: () => wait(300), setSums: () => wait(300), sums: async () => { await wait(300); return SUMS; },
    past: async () => {
      await wait(300);
      if (state === 'past2') throw new CoachError('network');
      return state === 'past1' ? [] : pastLines(PAST);
    },
    agree: () => wait(300),
    stop: () => wait(300).then(() => false),
    finish: () => wait(100),
    save: async () => { await wait(300); return 'dev-goal'; },
    buttonOff: async () => off,
    setButtonOff: async (_user, next) => { await wait(300); off = next; sessionStorage.setItem('dev.coach-button', off ? 'off' : 'on'); },
    ask: async ({ text }) => {
      if (state === 'thinking') await new Promise(() => undefined);
      await wait();
      if (breaks[state]) throw new CoachError(breaks[state]!);
      const reply: CoachReply = sent < 2 ? CHAT[sent]!.reply : PLANNED.reply;
      sent += 1;
      return { session_id: 'dev-session', said: text, reply, turns_left: 8 - sent };
    },
  };
}

/** ?coach=<state> on another preview: the coach's button over that page, with the tab bar the button stands on. */
export function WithCoach({ client, user, bar, children }: { client: QueryClient; user: string; bar?: boolean; children: ReactNode }) {
  const [api] = useState(() => {
    const state = new URLSearchParams(window.location.search).get('coach');
    if (!state) return null;
    const made = pretend(state);
    void made.state().then((now) => client.setQueryData(coachKey(user), now));
    return made;
  });
  if (!api) return children;
  return <CoachApiContext.Provider value={api}>{children && <main id="main">{children}</main>}{bar && <div style={{ position: 'sticky', bottom: 0, zIndex: 10 }}><BottomNav /></div>}<CoachDock /></CoachApiContext.Provider>;
}

/** The page behind it: empty, and the coach open. */
export function Component() {
  const { ask, open } = useCoachPanel();
  useEffect(() => { if (!ask) open(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

export function CoachPreview() {
  const { state = 'agree' } = useParams();
  const [{ api, client }] = useState(() => {
    const made = pretend(state);
    const qc = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
    const today = new Date();
    const next = nextMonthStart(today);
    qc.setQueryData(profileKey(USER.id), {
      id: USER.id, first_name: 'Yusuf', gender: new URLSearchParams(window.location.search).has('sister') ? 'sister' : 'brother',
      time_zone: 'Africa/Lagos', family_visibility_at: null, deletion_requested_at: null, created_at: '2026-03-02T09:00:00Z',
    });
    qc.setQueryData(goalsKey(SPACE.id, USER.id, monthStart(today)), [
      goal('g1', monthStart(today), 'Pray all five on time', 'faith', ['Pray Fajr on time']),
      goal('g2', monthStart(today), 'Walk every day', 'health', ['Walk for 20 minutes']),
    ]);
    qc.setQueryData(goalsKey(SPACE.id, USER.id, next), state === 'busy'
      ? [goal('n1', next, 'Finish the Arabic course', 'learning', ['One lesson', 'Put my phone in another room', 'Learn 5 words', 'Revise', 'Write a page', 'Listen on the way home', 'Sleep by 10pm', 'Stretch'])] : []);
    qc.setQueryData(['inbox-unread', USER.id], 0);
    void made.state().then((now) => qc.setQueryData(coachKey(USER.id), now));
    return { api: made, client: qc };
  });
  return (
    <QueryClientProvider client={client}>
      <AuthContext.Provider value={{ status: 'signed-in', user: USER }}>
        <SpaceContext.Provider value={SPACE}>
          <CoachApiContext.Provider value={api}>
            <AppShell />
          </CoachApiContext.Provider>
        </SpaceContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>
  );
}
