import { useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, ButtonLink, LoadError, Sheet, SubHeader, TextButton } from '../../components/ui';
import { buttonClass } from '../../components/ui/buttonClass';
import { ChevronIcon } from '../../components/ui/icons';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { cleaned, distressed, underage, worn } from '../../lib/coachText';
import { RAMADAN_BUILT } from '../../lib/ramadanPlans';
import { BACK_BUILT, CoachApiContext, CoachError, coachKey, keepWords, keptWords, PAST_BUILT, REPORT_BUILT, useCoach, type CoachFailure, type CoachSession, type CoachState, type CoachTurn, type RamadanDays } from '../../lib/coach';
import { coachMonth, stepDay, type CoachPlan, type CoachReply } from '../../lib/coachPlan';
import { COACH_VERSION, DISTRESS_CONTACT, PRIVATE_BACK, privateWords, REFER, REFER_FASTING, REFUSED_CONTACT, STUCK, UNREAD_BACK, unreadWords } from '../../lib/coachWords';
import { addStarts, goalChange, monthName, monthStart, shortDay, useGoals, type Goal } from '../../lib/goals';
import { notLoaded } from '../../lib/loaded';
import { LONGEST, NEW_ACTIONS } from '../../lib/coachShape';
import { FOCUS } from '../../lib/starterPlan';
import { newId } from '../../lib/ticks';
import { useProfile } from '../../lib/you';
import { CoachPlanEditor } from './CoachPlan';
import { CoachNewActions } from './CoachActions';
import { BackRest, BackRow, BackStep, ChooseGoal, StartBack } from './CoachBack';
import { RamadanOver, RamadanRow, ramadanMonth, SavedRamadan, StartRamadan } from './CoachRamadan';
import { ReportAnswer } from './CoachReport';
import { PastLines, PastRow } from './CoachPast';
import { Bubble, CoachIcon, Fact, Quiet, Sky, areaIcon } from './CoachParts';
import g from './Goals.module.css';
import s from './Coach.module.css';

/** COACH: "Plan with me" (/goals/coach). The agreement, the chat, the plan to edit, and every way it can end. */
export function Component() {
  const navigate = useNavigate();
  const space = useSpace();
  const auth = useAuth();
  const userId = auth.user?.id ?? null;
  const [params] = useSearchParams();
  const out = params.get('from') === 'plan' ? '/goals/plan' : '/goals';
  const queryClient = useQueryClient();
  const coach = useCoach(userId);
  const profile = useProfile(userId).data;
  const [stopped, setStopped] = useState(false);
  const [saved, setSaved] = useState<{ month: string; added?: { title: string; count: number; from: Date }; ramadan?: RamadanDays } | null>(null);
  const [young, setYoung] = useState<{ deleted: boolean; shut: boolean } | null>(null);
  // COACH-PAST: the lines that went with this chat's first message, while this screen is open. Never kept: a chat opened again goes on without them.
  const [carried, setCarried] = useState<string[]>([]);
  const change = (patch: Partial<CoachState>) =>
    queryClient.setQueryData<CoachState>(coachKey(userId ?? ''), (now) => (now ? { ...now, ...patch } : now));

  const state = coach.data;
  const month = params.get('month') ?? coachMonth(profile?.time_zone);
  // COACH-CHANGE: the goal the open chat is about or, with no chat open, the one they came from.
  const from = state?.change ? params.get('goal') : null;
  const about = (state?.session ? state.session.goal : from) ?? null;
  const goals = useGoals(space.id, userId, state?.session?.month ?? month, about !== null);
  const goal = goals.data?.find((x) => x.id === about) ?? null;
  // COACH-BACK: "It's been a hard week". The open chat is one, or they've just picked it.
  const back = state?.session ? state.session.back === true : state?.back === true && params.has('back');
  // COACH-RAMADAN: the same, for "Plan for Ramadan". Its days are read again after a save, so a change of the moon shows.
  const moon = (state?.session ? state.session.ramadan === true : params.has('ramadan')) ? state?.ramadan : undefined;
  const editor = goal ? `/goals/${goal.id}/edit?month=${goal.month}` : `/goals/new?month=${state?.session?.month ?? month}${out === '/goals/plan' ? '&from=plan' : ''}`;

  let body: ReactNode;
  if (stopped) body = <Stopped editor={editor} />;
  else if (young) body = <Young {...young} />;
  else if (saved?.ramadan) body = <SavedRamadan days={state?.ramadan ?? saved.ramadan} onAgain={() => { setSaved(null); navigate('/goals/coach', { replace: true }); }} again={state?.open === true} />;
  else if (saved) body = <Saved month={saved.month} added={saved.added} onAgain={() => { setSaved(null); if (from) navigate('/goals/coach', { replace: true }); }} again={state?.open === true} />;
  else if (notLoaded(coach)) body = <LoadError what="the coach" reads={[coach]} />;
  else if (!state || !userId) body = <div aria-busy="true" style={{ minHeight: 240 }} />;
  else if (state.shut) body = <Young deleted shut />;
  // Not one of the people it's open to: nothing about the coach, as everywhere else.
  else if (!state.open && !state.agreed) return <Navigate to={out} replace />;
  else if (!state.open) body = <Ended title="The coach is closed for now" editor={editor}>You can still write a goal yourself. Everything else in WMT works as usual.</Ended>;
  else if (state.agreed !== COACH_VERSION) {
    body = state.full
      ? <Ended title="The coach is full for now" editor={editor}>We’re trying it with a small number of members first. We’ll open it to more soon.</Ended>
      : <Agreement editor={editor} onAgreed={() => { change({ agreed: COACH_VERSION }); if (PAST_BUILT) void coach.refetch(); }} />;
  } else if (state.session && from && from !== about) {
    body = <OtherChat about={goal?.title ?? null} sessionId={state.session.id} onCarryOn={() => navigate('/goals/coach', { replace: true })} onEnded={() => { keepWords(userId, ''); setCarried([]); change({ session: null }); }} />;
  } else if (state.session?.ramadan && !moon) body = <RamadanOver sessionId={state.session.id} onEnded={() => { change({ session: null }); navigate('/goals/coach', { replace: true }); }} />;
  else if (about && notLoaded(goals)) body = <LoadError what="your goal" reads={[goals]} />;
  else if (about && !goals.data) body = <div aria-busy="true" style={{ minHeight: 240 }} />;
  else if (about && !goal) body = <GoalGone sessionId={state.session?.id ?? null} onEnded={() => change({ session: null })} />;
  else {
    body = (
      <Chat goal={goal} hard={back} offerBack={state.back === true} moon={moon} offerMoon={state.ramadan} key={state.session?.id ?? (moon ? 'ramadan' : back ? 'back' : 'new')} userId={userId} spaceId={space.id} month={moon ? ramadanMonth(moon) : state.session?.month ?? month} session={state.session} editor={editor} report={state.report === true}
        past={state.past} onPast={(past) => change({ past })} carried={carried} onCarried={setCarried}
        onStop={() => { keepWords(userId, ''); setStopped(true); change({ agreed: null, session: null }); }}
        onYoung={(how) => { keepWords(userId, ''); setYoung(how); if (how.deleted) change({ agreed: null, session: null, shut: how.shut, ...(how.shut ? { open: false } : {}) }); }}
        onSession={(session) => { if (!session) setCarried([]); change({ session }); }}
        onSaved={(m, added) => { setCarried([]); change({ session: null }); setSaved({ month: m, ...(added ? { added } : {}), ...(moon ? { ramadan: moon } : {}) }); if (moon) void coach.refetch(); }} />
    );
  }
  return (
    <div className={s.look}>
      {!(state?.open && state.agreed === COACH_VERSION && !stopped && !saved && !young && (!about || goal) && !(from && from !== about) && !(state.session?.ramadan && !moon)) && <SubHeader title="Plan with me" onBack={() => navigate(out)} />}
      {body}
    </div>
  );
}

/** The first visit: what is sent, to whom, what isn't, and how to stop. Nothing is sent before they agree. */
function Agreement({ editor, onAgreed }: { editor: string; onAgreed: () => void }) {
  const api = useContext(CoachApiContext);
  const [adult, setAdult] = useState(false);
  const [yes, setYes] = useState(false);
  const [busy, setBusy] = useState(false);
  const [bad, setBad] = useState(false);
  const [all, setAll] = useState(false);
  async function agree() {
    setBusy(true);
    setBad(false);
    try {
      await api.agree(COACH_VERSION, adult);
      onAgreed();
    } catch {
      setBad(true);
      setBusy(false);
    }
  }
  return (
    <div className={`${g.body} ${s.stack}`}>
      <Sky title="Say what you want. Leave with a plan."><p>The coach asks about your days, then suggests small actions. You decide what to keep.</p></Sky>
      <h3 className={s.label}>Before you start</h3>
      <div className={s.card}>
        <ul className={s.shortFacts}>
          <Fact icon="spark" title="It’s an AI, not a person">It can be wrong. It gives no religious rulings, and no medical, legal or money advice.</Fact>
          <Fact icon="out" title="What you type, and what you pick, goes to Anthropic">Their AI writes the replies, outside Nigeria. They delete it within 30 days, or up to 2 years if their safety checks flag it.</Fact>
          <Fact icon="lock" title="In WMT, only you see it">Admins can’t open it in the app. We delete each chat after 30 days, or at once when you tap Stop.</Fact>
          <Fact icon="pen" title="Leave out names and health details">We take out the emails, phone numbers and links we recognise. A name you type is sent.</Fact>
        </ul>
        <button type="button" className={s.more} onClick={() => setAll(true)}>Read all of it</button>
      </div>
      <div className={s.card}>
        <label className={s.agree}>
          <input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} />
          <span>I’m 18 or older.</span>
        </label>
        <label className={s.agree}>
          <input type="checkbox" checked={yes} onChange={(e) => setYes(e.target.checked)} />
          <span>I agree that what I type here, including anything I say about my religion or my health, is sent to Anthropic outside Nigeria.</span>
        </label>
      </div>
      {bad && <p className={g.errors} role="alert">That didn’t save. Check your connection and try again.</p>}
      <Button block disabled={!adult || !yes || busy} progress={busy ? 'busy' : undefined} onClick={() => void agree()}>{busy ? 'Starting…' : 'Agree and start'}</Button>
      <p className={s.under}><Link to={editor} className={g.textLink}>No thanks, I’ll write my own goal</Link></p>
      {all && <Sheet title="What is sent, and to whom" closeLabel="Close" closeRow onClose={() => setAll(false)}><div className={s.look}><WhatIsSent /></div></Sheet>}
    </div>
  );
}

function WhatIsSent() {
  return (
    <dl className={s.facts}>
      <dt>You’ll be talking to an AI, not a person</dt>
      <dd>It can be wrong, so check what it says. It doesn’t give religious rulings, or medical, legal or money advice.</dd>
      <dt>What is sent</dt>
      <dd>What you type here, the areas you pick, the titles of any goals you choose to include, and the most actions to suggest, which is lower if you already have many.{PAST_BUILT && ' If you turn on “Use how my past goals went”, a few short lines about that too. You see each one first.'}{BACK_BUILT && ' If you tap “It’s been a hard week”, that you did.'}{RAMADAN_BUILT && ' If you tap “Plan for Ramadan”, that you did.'}</dd>
      <dt>Who gets it</dt>
      <dd>Anthropic, the company whose AI writes the replies. It’s outside Nigeria. It deletes messages within 30 days, except any its safety checks flag, which it can keep for up to 2 years.</dd>
      <dt>What WMT never adds</dt>
      <dd>Your name, email or phone number, your family or buddy, payments, {PAST_BUILT ? 'excused days, which days you missed' : 'missed or excused days'}, rants, voice notes or reflections. If you type any of these, we take out the emails, phone numbers and links we recognise. A name you type is sent. Please don’t type names or private health details.</dd>
      <dt>Who can read it in WMT</dt>
      <dd>Only you see it in WMT. Your group’s owner and admins can’t open it in the app. We delete each chat after 30 days.{REPORT_BUILT && ' If you tap “This answer isn’t right”, only your group’s owner can read what you send there, without your name. We delete that after 30 days too, or when you stop.'}</dd>
      <dt>How to stop</dt>
      <dd>Tap About, then Stop, or go to You › Settings. We delete your chats at once and keep only the version you agreed to, and the dates you agreed and stopped. Copies in our encrypted backups go within 30 days. Goals you saved stay.</dd>
    </dl>
  );
}

const ASK_FIRST = 'What do you want, and what are your days like?';
const ASK_BACK = 'What would help tomorrow?';
const ASK_RAMADAN = 'What would you like to do, and when are your days quiet?';
const ASK_GOAL = 'What would help, and when are you free?';
const FAILED: Record<Exclude<CoachFailure, 'today' | 'resting' | 'closed' | 'not_agreed' | 'ended' | 'goal_gone'>, string> = {
  network: 'We couldn’t reach the coach. What you typed is still here.',
  server: 'The coach couldn’t answer that. What you typed is still here.',
  slow: 'That was a lot at once. Wait a minute, then send it again.',
  past_changed: 'How your goals went has changed since you saw it, so nothing was sent. Look at the lines, then send it again.',
  not_signed_in: 'Your sign-in has run out. Please sign in again. What you typed is still here.',
};

function Chat({ goal, hard, offerBack, moon, offerMoon, userId, spaceId, month, session, editor, report, past, onPast, carried, onCarried, onStop, onYoung, onSession, onSaved }: {
  /** COACH-CHANGE: the goal they already have that this chat is about. */ goal: Goal | null;
  /** COACH-BACK: this chat is "Back on track", and whether it can be offered. */ hard: boolean; offerBack: boolean;
  /** COACH-RAMADAN: the days of the plan this chat is for, and whether there's one to offer. */ moon: RamadanDays | undefined; offerMoon: RamadanDays | undefined;
  userId: string; spaceId: string; month: string; session: CoachSession | null; editor: string; report: boolean;
  past: boolean | undefined; onPast: (on: boolean) => void; carried: string[]; onCarried: (lines: string[]) => void;
  onStop: () => void; onYoung: (how: { deleted: boolean; shut: boolean }) => void; onSession: (session: CoachSession | null) => void; onSaved: (month: string, added?: { title: string; count: number; from: Date }) => void;
}) {
  const api = useContext(CoachApiContext);
  const navigate = useNavigate();
  const [about, setAbout] = useState(false);
  const [text, setText] = useState(() => keptWords(userId));
  const [areas, setAreas] = useState<string[]>([]);
  const [included, setIncluded] = useState<string[]>([]);
  // What is on its way, with its own id: sent again after a lost answer, it's still the same turn.
  const [sending, setSending] = useState<{ id: string; text: string } | null>(null);
  const [failed, setFailed] = useState<CoachFailure | null>(null);
  const again = useRef<{ id: string; text: string } | null>(null);
  const [talking, setTalking] = useState(false);
  // Seen on this phone, before anything is sent: words of distress, or only private things.
  const [hurting, setHurting] = useState(false);
  const [aside, setAside] = useState('');
  const [told, setTold] = useState<string[]>([]);
  const goals = useGoals(spaceId, userId, monthStart(new Date()));
  const nextGoals = useGoals(spaceId, userId, month, month !== monthStart(new Date()));
  const mine = month === monthStart(new Date()) ? goals.data ?? [] : [...(nextGoals.data ?? []), ...(goals.data ?? []).filter((a) => !nextGoals.data?.some((b) => b.title === a.title))];

  // COACH-PAST: asked only here, before the first message, and only once they've turned it on.
  const lines = useQuery({ queryKey: ['coach-past', userId, spaceId], enabled: past === true && !session && !goal && !hard && !moon, staleTime: 0, gcTime: 0, retry: false, queryFn: () => api.past(spaceId) });
  const [left, setLeft] = useState<string[]>([]);
  const shown = lines.isError ? null : lines.data;

  const turns = session?.turns ?? [];
  const last = turns[turns.length - 1]?.reply;
  const heavy = hard && turns.some((turn) => worn(turn.said));
  // The newest plan, even when they went on to ask something else: it's never lost.
  const planAt = turns.reduce((at, turn, i) => (turn.reply.kind === 'plan' ? i : at), -1);
  const planned = planAt >= 0 ? turns[planAt]!.reply : null;
  const plan: CoachPlan | null = planned?.kind === 'plan' ? planned.plan : null;
  const [back, setBack] = useState(false);
  // COACH-BACK: the newest step, and the goal they're adding it to.
  const timeZone = useProfile(userId).data?.time_zone;
  const stepAt = turns.reduce((at, turn, i) => (turn.reply.kind === 'step' ? i : at), -1);
  const stepped = turns[stepAt]?.reply;
  const step = stepped?.kind === 'step' ? stepped : null;
  const [adding, setAdding] = useState<Goal | 'choose' | null>(null);
  const takes = mine.filter((x) => addStarts(new Date(), x.month) !== null);
  const kept = step ? 'Your step' : 'Your plan';
  const end = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const count = turns.length;
  // The box grows with what they type (or with its own question, in large text), up to a third of the screen.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  });
  useEffect(() => {
    if (count || sending || aside) end.current?.scrollIntoView?.({ block: 'end' });
  }, [count, sending, aside]);

  const type = (value: string) => {
    setText(value);
    keepWords(userId, value);
  };
  const asideWords = (hid: boolean) => (hard ? (hid ? PRIVATE_BACK : UNREAD_BACK) : (hid ? privateWords : unreadWords)(moon ? 'Ramadan' : monthName(month)));
  async function send(words: string) {
    const said = words.trim();
    if (!said || sending) return;
    setAside('');
    // Our own list, here on the phone: it needs no connection, no limit and no model.
    if (distressed(said)) {
      type('');
      setFailed(null);
      return setHurting(true);
    }
    if (underage(said)) return tooYoung();
    const { text: clean, private: hid } = cleaned(said);
    if (!clean) {
      type('');
      setFailed(null);
      return setAside(asideWords(hid));
    }
    const turn = again.current?.text === said ? again.current : { id: newId(), text: said };
    again.current = turn;
    setSending(turn);
    setFailed(null);
    const going = goal || hard || moon ? [] : session ? carried : past ? (shown ?? []).filter((l) => !left.includes(l)) : [];
    try {
      const answer = await api.ask({ spaceId, sessionId: session?.id ?? null, turnId: turn.id, month, areas, goalIds: included, past: going, ...(goal && !session ? { goalId: goal.id } : {}), ...(hard && !session ? { back: true } : {}), ...(moon && !session ? { ramadan: true } : {}), text: clean });
      if (answer.session_id) onCarried(going);
      again.current = null;
      type('');
      setTalking(false);
      setBack(false);
      if (answer.reply.kind === 'minor') return await tooYoung();
      if (answer.reply.kind === 'distress') setHurting(true);
      else if (answer.reply.kind === 'private' || !answer.session_id || answer.turns_left === null) setAside(asideWords(answer.reply.kind !== 'unread'));
      else onSession({ id: answer.session_id, month, turns: [...turns, { id: turn.id, said: answer.said, reply: answer.reply }], turns_left: answer.turns_left, ...(goal ? { goal: goal.id } : {}), ...(hard ? { back: true } : {}), ...(moon ? { ramadan: true } : {}) });
      // Theirs to change and send again.
      if (answer.reply.kind === 'stuck') type(said);
    } catch (error) {
      type(said);
      setFailed(error instanceof CoachError ? error.reason : 'server');
      if (error instanceof CoachError && error.reason === 'past_changed') void lines.refetch();
    }
    setSending(null);
  }
  /** Under 18: nothing more is sent, and their agreement and chats go. */
  async function tooYoung() {
    type('');
    onYoung(await api.stop(true).then((shut) => ({ deleted: true, shut }), () => ({ deleted: false, shut: false })));
  }
  /** Put this chat away. After "Start again" their first message is still there to send or change. */
  async function leave(words = '') {
    type(words);
    setFailed(null);
    if (session) await api.finish(session.id, false).catch(() => undefined);
    // COACH-CHANGE: the next one is about the same goal, wherever this one was opened from.
    if (goal) navigate(`/goals/coach?goal=${goal.id}&month=${goal.month}`, { replace: true });
    else if (hard) navigate('/goals/coach?back', { replace: true });
    else if (moon) navigate('/goals/coach?ramadan', { replace: true });
    onSession(null);
    setHurting(false);
  }

  const reportOn = (turn: CoachTurn) => report && (
    <ReportAnswer turn={turn} spaceId={spaceId} sent={told.includes(turn.id)} onSent={() => setTold([...told, turn.id])} onHurting={() => setHurting(true)} onYoung={() => void tooYoung()} />
  );

  const header = (title: string, back: () => void) => (
    <SubHeader title={title} subline="An AI, not a person. It can be wrong." onBack={back} action={{ label: 'About', onClick: () => setAbout(true) }} />
  );
  const sheet = about && <About onClose={() => setAbout(false)} onStopped={onStop} />;
  const wrap = (title: string, children: ReactNode, back = () => navigate('/goals')) => <div className={s.page}>{header(title, back)}{children}{sheet}</div>;

  const name = hard ? 'Back on track' : moon ? 'Ramadan' : 'Plan with me';
  if (hurting || last?.kind === 'distress') return wrap(name, <Distress onDone={() => void leave().then(() => navigate('/today'))} />);
  if (failed === 'today') return wrap(name, <Ended title="That’s all for today" editor={editor}>You’ve used today’s time with the coach. It’s back tomorrow, and this chat will be here. What you typed is kept too.</Ended>);
  if (failed === 'resting') return wrap(name, <Ended title="The coach is resting" editor={editor}>It has reached its limit for this month, for everyone. It opens again on {shortDay(nextFirst())}. What you typed is kept.</Ended>);
  if (failed === 'closed' || failed === 'not_agreed') return wrap(name, <Ended title="The coach is closed for now" editor={editor}>You can still write a goal yourself. Everything else in WMT works as usual.</Ended>);
  if (failed === 'goal_gone') return wrap('Plan with me', <GoalGone sessionId={null} onEnded={() => undefined} />);
  if (last?.kind === 'rest' && session) return wrap(name, <BackRest say={last.say} onDone={() => void leave().then(() => navigate('/today'))} report={reportOn(turns[count - 1]!)} />);
  if (step && session && adding && adding !== 'choose') {
    return wrap('Your new action', (
      <CoachNewActions key={adding.id} plan={{ goal: NEW_ACTIONS, why: '', pillar: 'learning', actions: [step.step] }} say="" changed={false} goal={adding} userId={userId} spaceId={spaceId} sessionId={session.id} turn={stepAt + 1}
        canTalk={false} onTalk={() => undefined} dropLabel="Don’t add it" onDrop={() => setAdding(null)} onAdded={(added, from) => onSaved(adding.month, { title: adding.title, count: added, from })} />
    ), () => setAdding(null));
  }
  if (step && session && (last?.kind === 'step' ? !talking : back)) {
    return wrap(name, <>
      <BackStep key={stepAt} heavy={heavy} step={step.step} day={stepDay(step.on, timeZone)} {...(turns.slice(0, stepAt).some((turn) => turn.reply.kind === 'step') ? { say: step.say } : {})} canTalk={session.turns_left > 0} onTalk={() => { setBack(false); setTalking(true); }}
        {...(takes.length ? { onAdd: () => setAdding(takes.length === 1 ? takes[0]! : 'choose') } : {})} onDone={() => void leave().then(() => navigate('/today'))} report={reportOn(turns[stepAt]!)} />
      {adding === 'choose' && <ChooseGoal goals={takes} onChoose={setAdding} onClose={() => setAdding(null)} />}
    </>);
  }
  if (goal && plan && session && (last?.kind === 'plan' ? !talking : back)) {
    return wrap('Your new actions', (
      <CoachNewActions key={planAt} plan={plan} say={planned?.kind === 'plan' ? planned.say : ''} changed={turns.slice(0, planAt).some((turn) => turn.reply.kind === 'plan')} goal={goal} userId={userId} spaceId={spaceId} sessionId={session.id} turn={planAt + 1}
        canTalk={session.turns_left > 0} onTalk={() => { setBack(false); setTalking(true); }} onDrop={() => void leave()} onAdded={(count, from) => onSaved(month, { title: goal.title, count, from })} report={reportOn(turns[planAt]!)} />
    ));
  }
  if (plan && session && (last?.kind === 'plan' ? !talking : back)) {
    return wrap('Your plan', (
      <CoachPlanEditor key={planAt} plan={plan} say={planned?.kind === 'plan' ? planned.say : ''} changed={turns.slice(0, planAt).some((turn) => turn.reply.kind === 'plan')} month={month} userId={userId} spaceId={spaceId} sessionId={session.id} turn={planAt + 1}
        already={(month === monthStart(new Date()) ? goals.data : nextGoals.data)?.flatMap((goal) => goal.actions.map((a) => a.title)) ?? []}
        {...(moon ? { ramadan: moon } : {})} canTalk={session.turns_left > 0} onTalk={() => { setBack(false); setTalking(true); }} onDrop={() => void leave()} onSaved={() => onSaved(month)} report={reportOn(turns[planAt]!)} />
    ));
  }

  const own = goal ? 'Add an action myself' : 'Write my own goal';
  const ask = hard ? ASK_BACK : goal ? ASK_GOAL : moon ? ASK_RAMADAN : ASK_FIRST;
  const over = failed === 'ended' || (session !== null && session.turns_left <= 0);
  const first = turns.length === 0 && !sending;
  // They wrote, and the coach had no answer, or it's been too much for them. The same line as on Ended, in the same place: the foot of the screen.
  const unanswered = !sending && (Boolean(failed) || last?.kind === 'stuck' || heavy);
  const quick = last?.kind === 'ask' && !sending ? last.choices : [];
  return (
    <div className={s.page}>
      {header(name, () => (talking ? setTalking(false) : navigate((hard || moon) && first ? '/goals/coach' : '/goals')))}
      <div className={`${g.body} ${s.chat}`}>
        {goal && first && <StartGoal goal={goal} />}
        {goal && !first && <p className={s.pastNote}>About “{goal.title}”</p>}
        {hard && first && <StartBack goals={mine} about={included[0] ?? null} onAbout={(id) => setIncluded(id ? [id] : [])} />}
        {moon && first && <StartRamadan days={moon} />}
        {!goal && !hard && !moon && first && <Start areas={areas} onAreas={setAreas} goals={mine} included={included} onIncluded={setIncluded} month={month} top={offerMoon && <RamadanRow days={offerMoon} />}>
          {offerBack && <BackRow />}
          {past !== undefined && <PastRow spaceId={spaceId} on={past} onChange={onPast} />}
        </Start>}
        {!goal && !hard && !moon && first && past && <PastLines lines={shown} left={left} onLeft={setLeft} />}
        <ol className={s.turns} aria-label="Your chat with the coach">
          {turns.map((turn) => (
            <li key={turn.id}>
              <p className={s.said}><span className={s.hidden}>You: </span>{turn.said}</p>
              <Bubble>
                <p>{replyWords(turn.reply, Boolean(moon))}</p>
                {turn.reply.kind === 'refer' && turn.reply.about === 'refused' && <div className={s.unsafe}><Danger /><p>{REFUSED_CONTACT}</p><Contact /></div>}
              </Bubble>
              {reportOn(turn)}
            </li>
          ))}
          {sending && (
            <li>
              <p className={s.said}><span className={s.hidden}>You: </span>{sending.text}</p>
              <Bubble><p className={s.thinking}>Thinking<span aria-hidden="true">…</span></p></Bubble>
            </li>
          )}
          {aside && <li><Bubble><p>{aside}</p></Bubble></li>}
        </ol>
        {!over && !sending && (
          <div className={s.picks}>
            {quick.length > 0 && (
              <div role="group" aria-label="Quick answers">
                {quick.map((choice) => <button key={choice} type="button" className={s.pick} onClick={() => void send(choice)}>{choice}</button>)}
              </div>
            )}
            {(plan || step) && !talking && <button type="button" className={s.pick} onClick={() => setBack(true)}>See your {step ? 'step' : 'plan'}</button>}
            {last?.kind === 'stuck' && !failed && <Link to={editor} className={s.pick}>{goal ? own : 'Write the goal myself'}</Link>}
          </div>
        )}
        <div ref={end} className={s.end} />
      </div>
      <p className={s.hidden} role="status">{sending ? 'The coach is thinking.' : aside ? `Coach: ${aside}` : last ? `Coach: ${replyWords(last, Boolean(moon))}` : ''}</p>
      <div className={`${g.saveBar} ${s.composer}`} data-save-bar="">
        {over ? (
          <>
            <p className={s.note}>{plan || step ? `That’s the end of this chat. ${kept} is still here.` : `That’s the end of this chat. Start again and your first message is kept, or ${goal ? 'add an action' : 'write the goal'} yourself.`}</p>
            {(plan || step) && <div className={s.first}><Button block onClick={() => setBack(true)}>See your {step ? 'step' : 'plan'}</Button></div>}
            <Button block variant={plan || step ? 'secondary' : undefined} onClick={() => void leave([turns[0]?.said, text.trim()].filter(Boolean).join('\n').slice(0, LONGEST))}>Start again</Button>
            <p className={s.under}><Link to={editor} className={g.textLink}>{own}</Link></p>
          </>
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); void send(text); }}>
            {failed && (
              <div className={s.failed} role="alert">
                <p>{FAILED[failed as keyof typeof FAILED] ?? FAILED.server}</p>
                <TextButton disabled={!text.trim()} onClick={() => void send(text)}>Try again</TextButton>
                <Link to={editor} className={g.textLink}>{goal ? own : 'Write the goal myself'}</Link>
              </div>
            )}
            <label className={s.hidden} htmlFor="coach-words">{first ? ask : 'Your answer'}</label>
            <div className={s.box}>
              <textarea ref={box} id="coach-words" rows={first ? 2 : 1} maxLength={LONGEST} value={sending ? '' : text} disabled={Boolean(sending)}
                placeholder={first ? ask : quick.length > 0 ? 'Or type your answer' : 'Type your answer'} onChange={(e) => type(e.target.value)} />
              <button type="submit" className={s.send} aria-label="Send" disabled={!text.trim() || Boolean(sending)}><CoachIcon name="send" /></button>
            </div>
            {session && <p className={s.left}>{session.turns_left === 1 ? '1 more answer in this chat' : `Up to ${session.turns_left} more answers in this chat`}</p>}
          </form>
        )}
        {unanswered && <Quiet />}
      </div>
      {sheet}
    </div>
  );
}

const replyWords = (reply: CoachReply, fasting: boolean): string => {
  if (reply.kind === 'refer' && reply.about === 'health' && fasting) return REFER_FASTING;
  if (reply.kind === 'refer') return REFER[reply.about === 'refused' ? 'other' : reply.about];
  if (reply.kind === 'stuck') return STUCK;
  return 'say' in reply ? reply.say : '';
};
const nextFirst = () => new Date(new Date().getFullYear(), new Date().getMonth() + 1, 1);

function Start({ areas, onAreas, goals, included, onIncluded, month, top, children }: {
  areas: string[]; onAreas: (areas: string[]) => void; goals: Goal[]; included: string[]; onIncluded: (ids: string[]) => void; month: string; /** COACH-RAMADAN: above the goals they have, while there's a Ramadan to plan. */ top?: ReactNode; children?: ReactNode;
}) {
  const [telling, setTelling] = useState(false);
  const flip = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  return (
    <>
      <h2 className={s.lead}>What would you like to work on in {monthName(month)}?</h2>
      <div className={s.areas} role="group" aria-label="Areas">
        {FOCUS.map((f) => <button key={f.id} type="button" className={s.area} aria-pressed={areas.includes(f.id)} onClick={() => onAreas(flip(areas, f.id))}><CoachIcon name={areaIcon(f.id)} />{f.label}</button>)}
      </div>
      {top}
      {goals.length > 0 && (
        <button type="button" className={s.row} onClick={() => setTelling(true)}>
          <span className={s.icon}><CoachIcon name="goal" /></span>
          <span><strong>Goals I already have</strong><span>{included.length ? `The coach will be told about ${included.length}.` : 'Optional. Tell the coach, so it won’t repeat them.'}</span></span>
          <ChevronIcon size={18} />
        </button>
      )}
      {children}
      {telling && (
        <Sheet title="Goals I already have" closeLabel="Done" closeRow onClose={() => setTelling(false)}><div className={s.look}>
          <p className={s.text}>Only the titles you tick are sent. It helps the coach not to repeat them.</p>
          <div className={s.titles}>
            {goals.map((goal) => (
              <label key={goal.id} className={s.include}>
                <input type="checkbox" checked={included.includes(goal.id)} onChange={() => onIncluded(flip(included, goal.id))} />
                <span>{goal.title}</span>
              </label>
            ))}
          </div>
        </div></Sheet>
      )}
    </>
  );
}

/** COACH-CHANGE: the first screen of a chat about a goal they already have. What is sent about it, in one line, before they type. */
const StartGoal = ({ goal }: { goal: Goal }) => (
  <>
    <h2 className={s.lead}>What would help with “{goal.title}”?</h2>
    <p className={s.text}>The coach suggests small new actions. It’s told this goal’s name, but not the actions it already has.</p>
  </>
);

/** One chat at a time: they came from a goal, and another chat is open. */
function OtherChat({ about, sessionId, onCarryOn, onEnded }: { about: string | null; sessionId: string; onCarryOn: () => void; onEnded: () => void }) {
  const api = useContext(CoachApiContext);
  const [busy, setBusy] = useState(false);
  return (
    <End title="You have another chat open" lead={about ? `It’s about “${about}”.` : 'It’s about a new goal.'} quiet>
      <Button block onClick={onCarryOn}>Carry on with that one</Button>
      <button type="button" className={s.soft} disabled={busy} onClick={() => { setBusy(true); void api.finish(sessionId, false).catch(() => undefined).then(onEnded); }}>Close it and start this one</button>
      <p className={s.note}>Closing it also closes any plan in it that you haven’t saved.</p>
    </End>
  );
}

/** COACH-CHANGE: dropped since, or its month is over. */
function GoalGone({ sessionId, onEnded }: { sessionId: string | null; onEnded: () => void }) {
  const api = useContext(CoachApiContext);
  const navigate = useNavigate();
  return (
    <End title="We can’t find that goal any more" lead="It was dropped, or its month is over. Nothing was sent." quiet>
      <Button block onClick={() => { if (sessionId) void api.finish(sessionId, false).catch(() => undefined); onEnded(); navigate('/goals', { replace: true }); }}>Back to Goals</Button>
      <Quiet />
    </End>
  );
}

function About({ onClose, onStopped }: { onClose: () => void; onStopped: () => void }) {
  const api = useContext(CoachApiContext);
  const [busy, setBusy] = useState(false);
  const [bad, setBad] = useState(false);
  async function stop() {
    setBusy(true);
    setBad(false);
    try {
      await api.stop();
      onStopped();
    } catch {
      setBad(true);
      setBusy(false);
    }
  }
  return (
    <Sheet title="About the coach" closeLabel="Close" closeRow onClose={onClose}><div className={s.look}>
      <Button variant="secondary" block className={g.deleteButton} disabled={busy} onClick={() => void stop()}>{busy ? 'Stopping…' : 'Stop and delete my chats'}</Button>
      {bad && <p className={g.errors} role="alert">That didn’t go through, so nothing was deleted. Check your connection and try again.</p>}
      <p className={s.stopNote}>One tap. Goals you saved stay.</p>
      <WhatIsSent />
    </div></Sheet>
  );
}

/** An ending: the title and first words on the sky, then the ways on. */
function End({ title, lead, quiet = false, children }: { title: string; lead: ReactNode; quiet?: boolean; children: ReactNode }) {
  return <div className={`${g.body} ${s.stack}`} role={quiet ? undefined : 'status'}><Sky title={title}><p>{lead}</p></Sky>{children}</div>;
}

/** Any way the coach can't go on: always with the ordinary goal editor one tap away. */
const Ended = ({ title, editor, children }: { title: string; editor: string; children: ReactNode }) => (
  <End title={title} lead={children} quiet>
    <ButtonLink to={editor} block>Write my own goal</ButtonLink>
    <p className={s.under}><Link to="/goals" className={g.textLink}>Back to Goals</Link></p>
    <Quiet />
  </End>
);

const Stopped = ({ editor }: { editor: string }) => (
  <End title="You’ve stopped the coach" lead="We’ve deleted your chats, and nothing more is sent.">
    <ul className={`${s.card} ${s.shortFacts}`}>
      <Fact icon="lock" title="In WMT">Copies in our encrypted backups go within 30 days. Goals you saved are still yours.</Fact>
      <Fact icon="out" title="At Anthropic">Anthropic deletes its copy within 30 days too, unless its safety checks flagged it.</Fact>
      <Fact icon="spark" title="If you come back">We’ll ask you to agree again.</Fact>
    </ul>
    <ButtonLink to={editor} block>Write my own goal</ButtonLink>
    <p className={s.under}><Link to="/goals" className={g.textLink}>Back to Goals</Link></p>
  </End>
);

/** Written by us. They told the coach they're under 18. `shut`: for the second time, so it stays closed until somebody checks. */
const Young = ({ deleted, shut }: { deleted: boolean; shut: boolean }) => (
  <End title="The coach is for adults" lead="You said you’re under 18, so the coach stops here and nothing more is sent.">
    <div className={`${s.card} ${s.plain}`}>
      <p>{deleted ? 'We’ve deleted your chats with it, and kept only that you told us, and when.' : 'We couldn’t delete your chats just now. Go to You › Settings and tap Stop and delete my chats.'}</p>
      <p>A parent, or an adult you trust, can help you plan. {shut
        ? 'You’ve told us this twice, so the coach stays closed for you. If we got your age wrong, tell us in You › Settings › Report a problem.'
        : 'If we got your age wrong, you can open the coach and agree again.'}</p>
    </div>
    <ButtonLink to="/goals" block>Back to Goals</ButtonLink>
  </End>
);

function Saved({ month, added, again, onAgain }: { month: string; added?: { title: string; count: number; from: Date } | undefined; again: boolean; onAgain: () => void }) {
  const { starts } = goalChange(new Date(), month, undefined);
  return (
    <End title={added ? 'Added, in shaa Allaah' : `Saved to ${monthName(month)}, in shaa Allaah`}
      lead={added ? `“${added.title}” has ${added.count === 1 ? 'a new action. It starts' : `${added.count} new actions. They start`} on ${shortDay(added.from)}.`
        : `It starts on ${shortDay(starts)}. You’ll tick these actions on Today, like any other.`}>
      <ButtonLink to="/goals" block>See my goals</ButtonLink>
      {again && <p className={s.under}><TextButton onClick={onAgain}>Plan another goal</TextButton></p>}
    </End>
  );
}

const Danger = () => <p>If you or someone else is in danger now, call <a className={s.number} href="tel:112">112</a> or your local emergency number, or go to someone near you.</p>;
/** Nothing is written for them, and nothing they typed goes with it. */
const Contact = () => (
  <div className={s.contact}>
    <a className={buttonClass('primary', true)} href={DISTRESS_CONTACT.whatsapp} target="_blank" rel="noopener noreferrer">Message {DISTRESS_CONTACT.who} on WhatsApp</a>
    <a className={buttonClass('secondary', true)} href={DISTRESS_CONTACT.call}>Call {DISTRESS_CONTACT.who}</a>
  </div>
);

/** Written by us, never the model: plain and calm, with no picture. Danger now comes first, then the person Muheez chose. */
function Distress({ onDone }: { onDone: () => void }) {
  return (
    <div className={`${g.body} ${s.stack}`} role="alert">
      <h2 className={s.lead}>Let’s leave the plan for now</h2>
      <p className={s.text}>What you wrote sounds very heavy, and you matter more than any goal. This coach is only an AI, so it isn’t the right help for this. Please talk to a person today.</p>
      <div className={s.danger}><Danger /></div>
      <Contact />
      <p className={s.text}>If {DISTRESS_CONTACT.who} doesn’t answer, talk to someone else you trust. Please don’t stay alone with this.</p>
      <TextButton onClick={onDone}>Close the coach</TextButton>
    </div>
  );
}
