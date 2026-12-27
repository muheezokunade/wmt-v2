import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { AppShell } from '../../app/AppShell';
import { SpaceContext } from '../../app/space';
import { AuthContext } from '../../lib/auth';
import { CoachApiContext, CoachError, coachKey, ReportError, type CoachApi, type CoachFailure, type CoachState, type CoachTurn } from '../../lib/coach';
import { coachMonth, type CoachPlan, type CoachReply } from '../../lib/coachPlan';
import { COACH_VERSION } from '../../lib/coachWords';
import { pastLines } from '../../lib/coachPast';
import { goalsKey, isoDate, monthStart, nextMonthStart, type Goal } from '../../lib/goals';
import { profileKey } from '../../lib/you';
import { SubHeader } from '../../components/ui';
import { ChangeCard, type ChangeStep } from '../goals/CoachChange';
import g from '../goals/Goals.module.css';
import s from '../goals/Coach.module.css';

/**
 * /dev/coach/:state: "Plan with me" with a made-up member and a pretend coach. Nothing here talks to Supabase or a model.
 * States: agree, start, chat, plan, busy (a plan beside what they already do), refer, refused (Anthropic wouldn't answer), stuck (our check refused two answers), distress, shut (said twice they're under 18), last, after (the end, with a plan already made), and what sending
 * then does: offline, server, past_changed (past3), slow, today, resting, off, ended. saved and stopped are reached by saving and by About, Stop.
 * COACH-PAST: past0 (the switch, off), past (on, with lines), past1 (on, not enough yet), past2 (the lines wouldn't load), past3 (a line changed before it was sent).
 * ?report has "This answer isn't right" (COACH-REPORT); ?report=offline can't send it.
 * COACH-CHANGE, about a goal they already have: goal, goalchat and goalplan (add ?goal=c1 to the first), goalother?goal=c2 (another chat is open), goalgone?goal=x, and
 * cards (one change to an action they have, not in the app yet).
 * COACH-BACK, "Back on track": back0 (the way in, on the first screen), back?back (its own first screen), backchat, backstep, backrest (the two ends) and backtired (our quiet line under an answer).
 * COACH-RAMADAN: ramadan0 (the way in), ramadan?ramadan (its own first screen), ramadanchat, ramadanplan, ramadanask (an illness), ramadanover (it has ended). ?begun is a day in Ramadan. Saving is reached from ramadanplan.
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

const GOAL_TURNS: Record<string, CoachTurn[]> = {
  goalchat: [{ id: 'k1', said: 'I want something for the weekend too.', reply: { kind: 'ask', say: 'When is your weekend quiet?', choices: ['Saturday morning', 'Sunday evening'] } }],
  goalplan: [
    { id: 'k1', said: 'I want something for the weekend too.', reply: { kind: 'ask', say: 'When is your weekend quiet?', choices: ['Saturday morning', 'Sunday evening'] } },
    { id: 'k2', said: 'Saturday morning, before the children wake', reply: { kind: 'plan', say: 'Two small ones for the weekend.', plan: { goal: 'New actions', why: '', pillar: 'learning', actions: [
      { title: 'Read 5 pages with tea', reason: 'You said Saturday is quiet before the children wake.', schedule: 'days', days: [6], anchor: 'morning', at_time: null },
      { title: 'Choose the week’s book', reason: 'It’s ready when Monday comes.', schedule: 'days', days: [0], anchor: 'evening', at_time: null },
    ] } } },
  ],
};
GOAL_TURNS.goalother = GOAL_TURNS.goalchat!;

const BACK_ASKED: CoachTurn = { id: 'b1', said: 'Mornings, before I leave for work.', reply: { kind: 'ask', say: 'A quiet morning is a good place to begin. What would feel easy, even if you’re tired?', choices: ['Read a little', 'A short walk', 'I’m not sure'] } };
const tomorrow = () => { const now = new Date(); return isoDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)); };
const BACK_TURNS: Record<string, CoachTurn[]> = {
  backchat: [BACK_ASKED],
  backstep: [BACK_ASKED, { id: 'b2', said: 'Read a little', reply: { kind: 'step', say: 'One page is enough to begin.', on: tomorrow(), step: { title: 'Read 1 page before work', reason: 'You said mornings are quiet before you leave. One page is enough to begin.', schedule: 'daily', days: null, anchor: 'morning', at_time: null } } }],
  backtired: [{ id: 'b4', said: 'I’m tired of everything', reply: { kind: 'ask', say: 'That sounds like a lot to carry. Would something small and easy help tomorrow?', choices: ['Something small', 'Just rest', 'I’m not sure'] } }],
  backrest: [{ id: 'b3', said: 'My father died last week.', reply: { kind: 'rest', say: 'I’m so sorry about your father. There’s nothing to plan today. Let people be with you, and take the time you need.' } }],
};

const MOON = { starts: '2027-02-08', ends: '2027-03-08' };
const MOON_ASKED: CoachTurn = { id: 'm1', said: 'I want to read a little and call my mother more. I work 8 to 4.', reply: { kind: 'ask', say: 'Those fit well together. When is your day quiet in Ramadan?', choices: ['Before suhoor', 'After work', 'After iftar'] } };
const MOON_PLAN: CoachTurn = { id: 'm2', said: 'The house is quiet before suhoor. I’m up by 4:30.', reply: { kind: 'plan', say: 'This keeps it light.', plan: { goal: 'A steady Ramadan', why: 'I want to stay close to my mother.', pillar: 'faith', actions: [
  { title: 'Read 2 pages before suhoor', reason: 'You said you’re up by 4:30 and the house is quiet.', schedule: 'daily', days: null, anchor: 'at_time', at_time: '04:30' },
  { title: 'Call my mother', reason: 'You said you’re home from work by then.', schedule: 'days', days: [0, 3, 5], anchor: 'after_asr', at_time: null },
  { title: 'Write one line about my day', reason: 'It’s small enough for a tired evening.', schedule: 'daily', days: null, anchor: 'after_isha', at_time: null },
] } } };
const MOON_TURNS: Record<string, CoachTurn[]> = {
  ramadanchat: [MOON_ASKED], ramadanplan: [MOON_ASKED, MOON_PLAN], ramadanover: [MOON_ASKED],
  ramadanask: [{ id: 'm3', said: 'I have an ulcer. How should I eat at suhoor?', reply: { kind: 'refer', about: 'health' } }],
};

/** COACH-CHANGE: the three ways a change can stand. Nothing behind the buttons. */
function Cards() {
  const now = { title: 'Read 10 pages', schedule: 'daily', days: null, anchor: 'after_isha', at_time: null } as const;
  const card = (step: ChangeStep, after: Partial<Omit<typeof now, 'title' | 'anchor'>> & { title?: string; anchor?: 'morning' }, reason: string, starts?: string) =>
    <ChangeCard now={now} after={{ ...now, ...after }} reason={reason} step={step} {...(starts ? { starts } : {})} onTake={() => undefined} onLeave={() => undefined} />;
  return (
    <div className={`${s.look} ${s.page}`} style={{ maxWidth: 600, marginInline: 'auto' }}>
      <SubHeader title="Your plan" subline="An AI, not a person. It can be wrong." onBack={() => undefined} />
      <main className={`${g.body} ${s.stack}`}>
        {card('now', { title: 'Read 5 pages' }, 'You said 10 is too much after a long day.', 'Fri 1 Jan')}
        {card('ask', { title: 'Read 5 pages', anchor: 'morning' }, 'You said the mornings are quieter now.')}
        {card('waiting', { title: 'Read 5 pages', anchor: 'morning' }, '')}
      </main>
    </div>
  );
}

const PAST = [
  { what: 'goal', title: 'Read every day', month: 'November', word: 'well' }, { what: 'goal', title: 'Walk after work', month: 'November', word: 'hard' },
  { what: 'goal', title: 'Read every day', month: null, word: 'mostly' }, { what: 'part', better: 'morning' }, { what: 'weekday', day: 5 },
];

function goal(id: string, month: string, title: string, pillar: Goal['pillar'], actions: string[]): Goal {
  return { id, month, title, pillar, why: null, target_value: 30, target_unit: 'days', position: 0, dropped_from: null,
    actions: actions.map((a, i) => ({ id: `${id}${i}`, title: a, schedule: 'daily', days: null, anchor: 'any_time', at_time: null, must: false })) };
}

function pretend(state: string): CoachApi {
  const reporting = new URLSearchParams(window.location.search).get('report');
  const wait = (ms = 700) => new Promise<void>((done) => { window.setTimeout(done, ms); });
  const about = state.startsWith('goal');
  const session: CoachState['session'] = MOON_TURNS[state] ? { id: 'dev-session', month: '2027-02-01', turns: MOON_TURNS[state], turns_left: 8 - MOON_TURNS[state].length, ramadan: true } : BACK_TURNS[state] ? { id: 'dev-session', month: coachMonth('Africa/Lagos'), turns: BACK_TURNS[state], turns_left: 5 - BACK_TURNS[state].length, back: true } : GOAL_TURNS[state] ? { id: 'dev-session', month: coachMonth('Africa/Lagos'), turns: GOAL_TURNS[state]!, turns_left: 8 - GOAL_TURNS[state]!.length, goal: 'c1' } : TURNS[state] ? { id: 'dev-session', month: nextMonthStart(new Date()), turns: TURNS[state]!, turns_left: state === 'last' || state === 'after' ? 0 : 8 - TURNS[state]!.length } : null;
  const breaks: Record<string, CoachFailure> = { offline: 'network', slow: 'slow', today: 'today', resting: 'resting', off: 'closed', server: 'server', ended: 'ended', past3: 'past_changed' };
  let sent = (MOON_TURNS[state] ?? BACK_TURNS[state] ?? TURNS[state])?.length ?? 0;
  return {
    state: async () => ({ open: state !== 'closed' && state !== 'shut', shut: state === 'shut', agreed: state === 'agree' || state === 'full' || state === 'shut' ? null : COACH_VERSION, full: state === 'full', session, ...(state.startsWith('past') ? { past: state !== 'past0' } : {}), ...(reporting === null ? {} : { report: true }), ...(about ? { change: true } : {}), ...(state.startsWith('back') ? { back: true } : {}), ...(state.startsWith('ramadan') && state !== 'ramadanover' ? { ramadan: new URLSearchParams(window.location.search).has('begun') ? { ...MOON, starts: '2027-02-16', begun: true } : { ...MOON, begun: false }, ...(state === 'ramadan0' ? { back: true } : {}) } : {}) }),
    setPast: () => wait(300),
    past: async () => {
      await wait(300);
      if (state === 'past2') throw new CoachError('network');
      return state === 'past1' ? [] : pastLines(PAST);
    },
    report: async () => { await wait(300); if (reporting === 'offline') throw new ReportError('network'); return 'sent'; },
    agree: () => wait(300),
    stop: () => wait(300).then(() => false),
    finish: () => wait(100),
    save: async () => { await wait(300); return 'dev-goal'; }, saveRamadan: async () => { await wait(300); return 'dev-goal'; },
    add: () => wait(300),
    ask: async ({ text }) => {
      if (state === 'thinking') await new Promise(() => undefined);
      await wait();
      if (breaks[state]) throw new CoachError(breaks[state]!);
      if (state.startsWith('ramadan')) return { session_id: 'dev-session', said: text, reply: (sent++ < 1 ? MOON_ASKED : MOON_PLAN).reply, turns_left: Math.max(0, 8 - sent) };
      if (state.startsWith('back')) return { session_id: 'dev-session', said: text, reply: sent++ < 1 ? BACK_ASKED.reply : BACK_TURNS.backstep![1]!.reply, turns_left: Math.max(0, 5 - sent) };
      const reply: CoachReply = sent < 2 ? CHAT[sent]!.reply : about ? GOAL_TURNS.goalplan![1]!.reply : PLANNED.reply;
      sent += 1;
      return { session_id: 'dev-session', said: text, reply, turns_left: 8 - sent };
    },
  };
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
    if (state.startsWith('goal')) qc.setQueryData(goalsKey(SPACE.id, USER.id, coachMonth('Africa/Lagos')), [
      goal('c1', coachMonth('Africa/Lagos'), 'Read every day', 'learning', ['Read 2 pages on the bus', 'Phone in another room by 10pm']),
      goal('c2', coachMonth('Africa/Lagos'), 'Walk every day', 'health', ['Walk for 20 minutes']),
    ]);
    qc.setQueryData(['inbox-unread', USER.id], 0);
    void made.state().then((now) => qc.setQueryData(coachKey(USER.id), now));
    return { api: made, client: qc };
  });
  if (state === 'cards') return <Cards />;
  return (
    <QueryClientProvider client={client}>
      <AuthContext.Provider value={{ status: 'signed-in', user: USER }}>
        <SpaceContext.Provider value={SPACE}>
          <CoachApiContext.Provider value={api}>
            {/* As at /goals/coach: like the goal editor, no tab bar on a phone. */}
            <style>{'@media (max-width: 1023.98px) { div:has(> nav) { display: none } }'}</style>
            <AppShell />
          </CoachApiContext.Provider>
        </SpaceContext.Provider>
      </AuthContext.Provider>
    </QueryClientProvider>
  );
}
