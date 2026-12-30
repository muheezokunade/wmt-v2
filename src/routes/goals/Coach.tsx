import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, ButtonLink, LoadError, Row, Sheet, TextButton } from '../../components/ui';
import { buttonClass } from '../../components/ui/buttonClass';
import { ChevronIcon } from '../../components/ui/icons';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { cleaned, distressed, underage } from '../../lib/coachText';
import { CoachApiContext, CoachError, coachKey, keepWords, keptWords, PAST_BUILT, REPORT_BUILT, SUMS_BUILT, useCoach, useCoachButton, type CoachFailure, type CoachSession, type CoachState, type CoachTurn } from '../../lib/coach';
import { linesOf, MOST_SUMS } from '../../lib/coachSums';
import { coachMonth, type CoachPlan, type CoachReply } from '../../lib/coachPlan';
import { COACH_VERSION, DISTRESS_CONTACT, privateWords, QUIET, REFER, REFUSED_CONTACT, STUCK, unreadWords } from '../../lib/coachWords';
import { goalChange, monthName, monthStart, shortDay, useGoals, withCommas, type Goal } from '../../lib/goals';
import { notLoaded } from '../../lib/loaded';
import { LONGEST } from '../../lib/coachShape';
import { useRoom } from '../../lib/coachPanel';
import { FOCUS } from '../../lib/starterPlan';
import { newId } from '../../lib/ticks';
import { useProfile } from '../../lib/you';
import { CoachPlanEditor } from './CoachPlan';
import { PastLines, PastRow } from './CoachPast';
import { SumsLines, SumsRow } from './CoachSums';
import { ReportAnswer } from './CoachReport';
import { Bubble, CoachFrame, CoachIcon, Fact, Page, areaIcon } from './CoachParts';
import g from './Goals.module.css';
import s from './Coach.module.css';

/** COACH: "Plan with me", in its sheet or window (CoachPanel). The agreement, the chat, the plan to edit, and every way it can end. */
export function Coach({ month: asked, plan: fromPlan = false }: { month?: string | null; plan?: boolean }) {
  const { shown, close } = useContext(CoachFrame);
  const space = useSpace();
  const auth = useAuth();
  const userId = auth.user?.id ?? null;
  const queryClient = useQueryClient();
  const coach = useCoach(userId);
  const profile = useProfile(userId).data;
  const [stopped, setStopped] = useState(false);
  // Stop's answer was lost. If the next look says they no longer agree, it worked.
  const [unsure, setUnsure] = useState(false);
  const [saved, setSaved] = useState<{ month: string; goal: string } | null>(null);
  const [young, setYoung] = useState<{ deleted: boolean; shut: boolean } | null>(null);
  // COACH-PAST: the lines that went with this chat's first message, until the app is opened afresh. Never kept: a chat opened again goes on without them.
  const [carried, setCarried] = useState<string[]>([]);
  // GOAL-SIM 3: the simulator's lines, the same way.
  const [carriedSums, setCarriedSums] = useState<string[]>([]);
  const dropLines = () => { setCarried([]); setCarriedSums([]); };
  const change = (patch: Partial<CoachState>) =>
    queryClient.setQueryData<CoachState>(coachKey(userId ?? ''), (now) => (now ? { ...now, ...patch } : now));
  // Put away with nothing left to do: the next time they open it, it's new.
  useEffect(() => { if (!shown) { setStopped(false); setSaved(null); setYoung(null); } }, [shown]);

  const state = coach.data;
  const month = asked ?? coachMonth(profile?.time_zone);
  const editor = `/goals/new?month=${state?.session?.month ?? month}${fromPlan ? '&from=plan' : ''}`;

  const worked = unsure && state?.agreed === null;
  useEffect(() => { if (worked && userId) keepWords(userId, ''); }, [worked, userId]);
  // Not one of the people it's open to: nothing about the coach, as everywhere else.
  const nothing = Boolean(state && !state.open && !state.agreed && !state.shut) && !stopped && !worked && !young && !saved;
  useEffect(() => { if (nothing && shown) close(); }, [nothing, shown, close]);

  if (stopped || worked) return <Stopped editor={editor} />;
  if (young) return <Young {...young} />;
  if (saved) return <Saved {...saved} onAgain={() => setSaved(null)} again={state?.open === true} />;
  if (notLoaded(coach)) return <Page title={NAME}><LoadError what="the coach" reads={[coach]} /></Page>;
  if (!state || !userId) return <Page title={NAME}><div aria-busy="true" style={{ minHeight: 240 }} /></Page>;
  if (state.shut) return <Young deleted shut />;
  if (nothing) return null;
  if (!state.open) return <Ended title="The coach is closed for now" editor={editor}>You can still write a goal yourself. Everything else in WMT works as usual.</Ended>;
  if (state.agreed !== COACH_VERSION) {
    return state.full
      ? <Ended title="The coach is full for now" editor={editor}>We’re trying it with a small number of members first. We’ll open it to more soon.</Ended>
      : <Agreement editor={editor} onAgreed={() => { change({ agreed: COACH_VERSION }); if (PAST_BUILT) void coach.refetch(); }} />;
  }
  return (
    <Chat key={state.session?.id ?? 'new'} userId={userId} spaceId={space.id} month={state.session?.month ?? month} session={state.session} editor={editor} report={state.report === true}
      past={state.past} onPast={(past) => { change({ past, ...(past ? {} : { sums: undefined }) }); if (past && SUMS_BUILT) void coach.refetch(); }} carried={carried} onCarried={setCarried}
      sums={state.past ? state.sums : undefined} onSums={(sums) => change({ sums })} carriedSums={carriedSums} onCarriedSums={setCarriedSums}
      onUnsure={() => setUnsure(true)}
      onStop={() => { keepWords(userId, ''); dropLines(); setStopped(true); change({ agreed: null, session: null }); }}
      onYoung={(how) => { keepWords(userId, ''); setYoung(how); if (how.deleted) change({ agreed: null, session: null, shut: how.shut, ...(how.shut ? { open: false } : {}) }); }}
      onSession={(session) => { if (!session) dropLines(); change({ session }); }}
      onSaved={(m, goal) => { dropLines(); change({ session: null }); setSaved({ month: m, goal }); }} />
  );
}
const NAME = 'Plan with me';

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
    <Page title={NAME} sky={<><h2>Say what you want. Leave with a plan.</h2><p>The coach asks about your days, then suggests small actions. You decide what to keep.</p></>}
      foot={<>
        {bad && <p className={g.errors} role="alert">That didn’t save. Check your connection and try again.</p>}
        <Button block disabled={!adult || !yes || busy} progress={busy ? 'busy' : undefined} onClick={() => void agree()}>{busy ? 'Starting…' : 'Agree and start'}</Button>
        <p className={s.under}><Link to={editor} className={g.textLink}>No thanks, I’ll write my own goal</Link></p>
      </>}>
      <h3 className={s.label}>Before you start</h3>
        <ul className={s.shortFacts}>
          <Fact icon="spark" title="It’s an AI, not a person">It can be wrong. It gives no religious rulings, and no medical, legal or money advice.</Fact>
          <Fact icon="out" title="What you type, and what you pick, goes to Anthropic">Their AI writes the replies, outside Nigeria. They delete it within 30 days, or up to 2 years if their safety checks flag it.</Fact>
          <Fact icon="lock" title="In WMT, only you see it">Admins can’t open it in the app. We delete each chat after 30 days, or at once when you tap Stop.</Fact>
          <Fact icon="pen" title="Leave out names and health details">We take out the emails, phone numbers and links we recognise. A name you type is sent.</Fact>
        </ul>
        <button type="button" className={s.more} onClick={() => setAll(true)}>Read all of it</button>
      <div className={s.ticks}>
        <label className={s.agree}>
          <input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} />
          <span>I’m 18 or older.</span>
        </label>
        <label className={s.agree}>
          <input type="checkbox" checked={yes} onChange={(e) => setYes(e.target.checked)} />
          <span>I agree that what I type here, including anything I say about my religion or my health, is sent to Anthropic outside Nigeria.</span>
        </label>
      </div>
      {all && <Sheet title="What is sent, and to whom" closeLabel="Close" closeRow onClose={() => setAll(false)}><div className={s.look}><WhatIsSent /></div></Sheet>}
    </Page>
  );
}

function WhatIsSent() {
  return (
    <dl className={s.facts}>
      <dt>You’ll be talking to an AI, not a person</dt>
      <dd>It can be wrong, so check what it says. It doesn’t give religious rulings, or medical, legal or money advice.</dd>
      <dt>What is sent</dt>
      <dd>What you type here, the areas you pick, the titles of any goals you choose to include, and the most actions to suggest, which is lower if you already have many.{PAST_BUILT && ' If you turn on “Use how my past goals went”, a few short lines about that too. You see each one first.'}{SUMS_BUILT && ' If you turn on “Use what the simulator worked out”, a line with its number for each goal you tick. You see those first too.'}</dd>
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
const FAILED: Record<Exclude<CoachFailure, 'today' | 'resting' | 'closed' | 'not_agreed' | 'ended'>, string> = {
  network: 'We couldn’t reach the coach. What you typed is still here.',
  server: 'The coach couldn’t answer that. What you typed is still here.',
  slow: 'That was a lot at once. Wait a minute, then send it again.',
  past_changed: 'How your goals went has changed since you saw it, so nothing was sent. Look at the lines, then send it again.',
  sums_changed: 'What the simulator worked out has changed since you saw it, so nothing was sent. Look at the lines, then send it again.',
  not_signed_in: 'Your sign-in has run out. Please sign in again. What you typed is still here.',
};

function Chat({ userId, spaceId, month, session, editor, report, past, onPast, carried, onCarried, sums, onSums, carriedSums, onCarriedSums, onStop, onUnsure, onYoung, onSession, onSaved }: {
  userId: string; spaceId: string; month: string; session: CoachSession | null; editor: string; report: boolean;
  past: boolean | undefined; onPast: (on: boolean) => void; carried: string[]; onCarried: (lines: string[]) => void;
  sums: boolean | undefined; onSums: (on: boolean) => void; carriedSums: string[]; onCarriedSums: (lines: string[]) => void;
  onStop: () => void; onUnsure: () => void; onYoung: (how: { deleted: boolean; shut: boolean }) => void; onSession: (session: CoachSession | null) => void; onSaved: (month: string, goal: string) => void;
}) {
  const api = useContext(CoachApiContext);
  const { shown, close, answered } = useContext(CoachFrame);
  const seen = useRef(shown);
  seen.current = shown;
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

  // COACH-PAST: asked only here, before the first message, while the coach is in front of them, and only once they've turned it on.
  const went = useQuery({ queryKey: ['coach-past', userId, spaceId], enabled: past === true && !session && shown, staleTime: 0, gcTime: 0, retry: false, queryFn: () => api.past(spaceId) });
  const [left, setLeft] = useState<string[]>([]);
  const lines = went.isError ? null : went.data;
  const going = session ? carried : past ? (lines ?? []).filter((l) => !left.includes(l)) : [];
  // GOAL-SIM 3: the same for the simulator's lines, of the goals they've ticked.
  const worked = useQuery({ queryKey: ['coach-sums', userId, spaceId], enabled: sums === true && !session && shown, staleTime: 0, gcTime: 0, retry: false, queryFn: () => api.sums(spaceId) });
  const [leftSums, setLeftSums] = useState<string[]>([]);
  const sumsNow = worked.isError ? null : worked.data && linesOf(worked.data, included).slice(0, MOST_SUMS);
  const goingSums = session ? carriedSums : sums ? (sumsNow ?? []).filter((l) => !leftSums.includes(l)) : [];
  const goingAll = going.length + goingSums.length;
  const list = useRef<HTMLDivElement>(null);
  // Only the part that scrolls is moved: scrollIntoView moves the window round it too, and takes the header with it.
  const toLines = () => {
    const at = list.current, view = at?.closest<HTMLElement>(`.${s.scroll}`);
    if (at && view) view.scrollTop += at.getBoundingClientRect().top - view.getBoundingClientRect().top - 76;
  };

  const turns = session?.turns ?? [];
  const last = turns[turns.length - 1]?.reply;
  // The newest plan, even when they went on to ask something else: it's never lost.
  const planAt = turns.reduce((at, turn, i) => (turn.reply.kind === 'plan' ? i : at), -1);
  const planned = planAt >= 0 ? turns[planAt]!.reply : null;
  const plan: CoachPlan | null = planned?.kind === 'plan' ? planned.plan : null;
  const [back, setBack] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const count = turns.length;
  const composer = useRef<HTMLDivElement>(null);
  /** The height of what's round the box while a message fits. */
  const around = useRef(0);
  // The box grows with what they type (or with its own question, in large text), up to a third of the screen. When a message is
  // too long, the words under the box take their room from inside it, so its top and the chat above it stay where they are.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const now = (composer.current?.offsetHeight ?? 0) - el.offsetHeight;
    if (!tooLong) around.current = now;
    el.style.maxHeight = tooLong && now > around.current ? `max(5.5rem, calc(var(--third) - ${now - around.current}px))` : '';
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  });
  useEffect(() => {
    if (count || sending || aside) end.current?.scrollIntoView?.({ block: 'end' });
  }, [count, sending, aside, shown]);
  // Opened again: what stopped them earlier may be over.
  useEffect(() => { if (shown) setFailed((now) => (now === 'today' || now === 'resting' || now === 'closed' ? null : now)); }, [shown]);

  // Nothing they typed, pasted or spoke is ever cut: past the limit the words stay, and Send waits.
  const tooLong = useMemo(() => overBy(text), [text]);
  const type = (value: string) => {
    setText(value);
    keepWords(userId, value);
  };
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
    // Only now: a line of distress gets our screen however long the message is.
    if (overBy(said)) return box.current?.focus();
    const { text: clean, private: hid } = cleaned(said);
    if (!clean) {
      type('');
      setFailed(null);
      return setAside((hid ? privateWords : unreadWords)(monthName(month)));
    }
    const turn = again.current?.text === said ? again.current : { id: newId(), text: said };
    again.current = turn;
    setSending(turn);
    setFailed(null);
    try {
      const answer = await api.ask({ spaceId, sessionId: session?.id ?? null, turnId: turn.id, month, areas, goalIds: included, ...(going.length ? { past: going } : {}), ...(goingSums.length ? { sums: goingSums } : {}), text: clean });
      if (answer.session_id) { onCarried(going); onCarriedSums(goingSums); }
      again.current = null;
      if (!seen.current) answered();
      type('');
      setTalking(false);
      setBack(false);
      if (answer.reply.kind === 'minor') return await tooYoung();
      if (answer.reply.kind === 'distress') setHurting(true);
      else if (answer.reply.kind === 'private' || !answer.session_id || answer.turns_left === null) setAside((answer.reply.kind === 'unread' ? unreadWords : privateWords)(monthName(month)));
      else onSession({ id: answer.session_id, month, turns: [...turns, { id: turn.id, said: answer.said, reply: answer.reply }], turns_left: answer.turns_left });
      // Theirs to change and send again.
      if (answer.reply.kind === 'stuck') type(said);
    } catch (error) {
      type(said);
      setFailed(error instanceof CoachError ? error.reason : 'server');
      if (error instanceof CoachError && error.reason === 'past_changed') void went.refetch().then(toLines);
      if (error instanceof CoachError && error.reason === 'sums_changed') void worked.refetch().then(toLines);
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
    onSession(null);
    setHurting(false);
  }

  const reportOn = (turn: CoachTurn) => report && (
    <ReportAnswer turn={turn} spaceId={spaceId} sent={told.includes(turn.id)} onSent={() => setTold([...told, turn.id])} onHurting={() => setHurting(true)} onYoung={() => void tooYoung()} />
  );
  const sheet = about && <About onClose={() => setAbout(false)} onStopped={onStop} onUnsure={onUnsure} />;
  const onAbout = () => setAbout(true);

  if (hurting || last?.kind === 'distress') return <><Distress onAbout={onAbout} onDone={() => void leave().then(close)} />{sheet}</>;
  if (failed === 'today') return <><Ended title="That’s all for today" editor={editor} onAbout={onAbout}>You’ve used today’s time with the coach. It’s back tomorrow, and this chat will be here. What you typed is kept too.</Ended>{sheet}</>;
  if (failed === 'resting') return <><Ended title="The coach is resting" editor={editor} onAbout={onAbout}>It has reached its limit for now, for everyone. What you typed is kept.</Ended>{sheet}</>;
  if (failed === 'closed' || failed === 'not_agreed') return <><Ended title="The coach is closed for now" editor={editor} onAbout={onAbout}>You can still write a goal yourself. Everything else in WMT works as usual.</Ended>{sheet}</>;
  if (plan && session && (last?.kind === 'plan' ? !talking : back)) {
    return (
      <><CoachPlanEditor onAbout={onAbout} key={planAt} plan={plan} say={planned?.kind === 'plan' ? planned.say : ''} changed={turns.slice(0, planAt).some((turn) => turn.reply.kind === 'plan')} month={month} userId={userId} spaceId={spaceId} sessionId={session.id} turn={planAt + 1}
        already={(month === monthStart(new Date()) ? goals.data : nextGoals.data)?.flatMap((goal) => goal.actions.map((a) => a.title)) ?? []}
        canTalk={session.turns_left > 0} onTalk={() => { setBack(false); setTalking(true); }} onDrop={() => void leave()} onSaved={(goal) => onSaved(month, goal)} report={reportOn(turns[planAt]!)} />{sheet}</>
    );
  }

  const over = failed === 'ended' || (session !== null && session.turns_left <= 0);
  const first = turns.length === 0 && !sending;
  // They wrote, and the coach had no answer. The same line as on Ended, in the same place: the foot of the screen.
  const unanswered = !sending && (Boolean(failed) || last?.kind === 'stuck');
  const quick = last?.kind === 'ask' && !sending ? last.choices : [];
  const foot = (
    <>
        {over ? (
          <>
            <p className={s.note}>{plan ? 'That’s the end of this chat. Your plan is still here.' : 'That’s the end of this chat. Start again and your first message is kept, or write the goal yourself.'}</p>
            {plan && <div className={s.first}><Button block onClick={() => setBack(true)}>See your plan</Button></div>}
            <Button block variant={plan ? 'secondary' : undefined} onClick={() => void leave([turns[0]?.said, text.trim()].filter(Boolean).join('\n'))}>Start again</Button>
            <p className={s.under}><Link to={editor} className={g.textLink}>Write my own goal</Link></p>
          </>
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); void send(text); }}>
            {failed && (
              <div className={s.failed} role="alert">
                <p>{FAILED[failed as keyof typeof FAILED] ?? FAILED.server}</p>
                <TextButton disabled={!text.trim()} onClick={() => void send(text)}>Try again</TextButton>
                <Link to={editor} className={g.textLink}>Write the goal myself</Link>
              </div>
            )}
            {/* The list can be out of sight, and they see every line before it's sent. */}
            {first && goingAll > 0 && <p className={s.going}>{goingAll === 1 ? `1 line about your ${goingSums.length ? '' : 'past '}goals goes` : `${goingAll} lines about your ${goingSums.length ? '' : 'past '}goals go`} with this. <button type="button" onClick={toLines}>See {goingAll === 1 ? 'it' : 'them'}</button></p>}
            <label className={s.hidden} htmlFor="coach-words">{first ? ASK_FIRST : 'Your answer'}</label>
            <div className={s.box}>
              <textarea ref={box} id="coach-words" rows={first ? 2 : 1} aria-invalid={tooLong > 0} aria-describedby={tooLong ? 'coach-too-long' : undefined} value={sending ? '' : text} disabled={Boolean(sending)}
                placeholder={first ? ASK_FIRST : quick.length > 0 ? 'Or type your answer' : 'Type your answer'} onChange={(e) => type(e.target.value)} />
              <button type="submit" className={s.send} aria-label="Send" aria-disabled={tooLong > 0} disabled={!text.trim() || Boolean(sending)}><CoachIcon name="send" /></button>
            </div>
            {tooLong > 0 ? <p id="coach-too-long" className={s.tooLong}>One message holds up to {withCommas(LONGEST)} characters. Yours is {withCommas(tooLong)} over, and all of it is still here.</p>
              : session && <p className={s.left}>{session.turns_left === 1 ? '1 more answer in this chat' : `Up to ${session.turns_left} more answers in this chat`}</p>}
          </form>
        )}
        {/* Too long to send: nobody has heard it, so the contact is there without a tap. */}
        {(unanswered || (tooLong > 0 && !over)) && <Quiet />}
    </>
  );
  return (
    <Page title={NAME} onBack={talking ? () => setTalking(false) : undefined} onAbout={onAbout} foot={foot} footRef={composer} footClass={s.composer}
      sky={first && <h2>What would you like to work on in {monthName(month)}?</h2>}>
        {first && <Start areas={areas} onAreas={setAreas} goals={mine} included={included} onIncluded={setIncluded} simulator={sums === true}>
          {past !== undefined && <PastRow spaceId={spaceId} on={past} onChange={onPast} />}
          {past && sums !== undefined && <SumsRow spaceId={spaceId} on={sums} onChange={onSums} />}
        </Start>}
        {first && past && <div ref={list}><PastLines lines={lines} left={left} onLeft={setLeft} />
          {sums && <SumsLines ticked={included.length} lines={sumsNow} left={leftSums} onLeft={setLeftSums} />}</div>}
        <ol className={s.turns} aria-label="Your chat with the coach">
          {turns.map((turn) => (
            <li key={turn.id}>
              <p className={s.said}><span className={s.hidden}>You: </span>{turn.said}</p>
              <Bubble>
                <p>{replyWords(turn.reply)}</p>
                {turn.reply.kind === 'refer' && turn.reply.about === 'refused' && <div className={s.unsafe}><Danger /><p>{REFUSED_CONTACT}</p><Contact /></div>}
              </Bubble>
              {reportOn(turn)}
            </li>
          ))}
          {sending && (
            <li>
              <p className={s.said}><span className={s.hidden}>You: </span>{sending.text}</p>
              <Bubble thinking><p className={s.thinking}>Thinking<span aria-hidden="true">…</span></p></Bubble>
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
            {plan && !talking && <button type="button" className={s.pick} onClick={() => setBack(true)}>See your plan</button>}
            {last?.kind === 'stuck' && !failed && <Link to={editor} className={s.pick}>Write the goal myself</Link>}
          </div>
        )}
        <div ref={end} className={s.end} />
      <p className={s.hidden} role="status">{tooLong > 0 ? 'Your message is too long to send.' : sending ? 'The coach is thinking.' : aside ? `Coach: ${aside}` : last ? `Coach: ${replyWords(last)}` : ''}</p>
      {sheet}
    </Page>
  );
}

/** How many characters a message is over. What is sent can be longer than what they typed: a short email becomes "[left out]". */
const overBy = (words: string): number => {
  const typed = words.trim().length - LONGEST;
  return typed > 0 ? typed : Math.max(0, cleaned(words).text.length - LONGEST);
};

const replyWords = (reply: CoachReply): string => {
  if (reply.kind === 'refer') return REFER[reply.about === 'refused' ? 'other' : reply.about];
  if (reply.kind === 'stuck') return STUCK;
  return reply.kind === 'ask' || reply.kind === 'plan' ? reply.say : '';
};

function Start({ areas, onAreas, goals, included, onIncluded, simulator, children }: {
  areas: string[]; onAreas: (areas: string[]) => void; goals: Goal[]; included: string[]; onIncluded: (ids: string[]) => void; simulator: boolean; children?: ReactNode;
}) {
  const [telling, setTelling] = useState(false);
  const flip = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  return (
    <>
      <div className={s.areas} role="group" aria-label="Areas">
        {FOCUS.map((f) => <button key={f.id} type="button" className={s.area} aria-pressed={areas.includes(f.id)} onClick={() => onAreas(flip(areas, f.id))}><CoachIcon name={areaIcon(f.id)} />{f.label}</button>)}
      </div>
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
          <p className={s.text}>{simulator ? 'Only the goals you tick are sent: the title, and what the simulator worked out. You see those lines before you send.' : 'Only the titles you tick are sent. It helps the coach not to repeat them.'}</p>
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

/** `onUnsure`: the answer to Stop was lost, so it may have worked. */
function About({ onClose, onStopped, onUnsure }: { onClose: () => void; onStopped: () => void; onUnsure: () => void }) {
  const api = useContext(CoachApiContext);
  const [busy, setBusy] = useState(false);
  const [bad, setBad] = useState(false);
  const button = useCoachButton(useAuth().user?.id ?? null, true);
  const { close } = useContext(CoachFrame);
  const room = useRoom();
  const navigate = useNavigate();
  /** To the switch for the round button. On a phone, leaving the page closes the coach by itself; a window is closed first. */
  function toButton() {
    onClose();
    if (room) close();
    navigate('/you/settings#coach-button');
  }
  async function stop() {
    setBusy(true);
    setBad(false);
    try {
      await api.stop();
      onStopped();
    } catch {
      onUnsure();
      setBad(true);
      setBusy(false);
    }
  }
  return (
    <Sheet title="About the coach" closeLabel="Close" closeRow onClose={onClose}><div className={s.look}>
      {button.known && <div className={s.toButton}><Row title={button.off ? 'Show the coach button' : 'Hide the coach button'} subline="Opens Settings. Your chats stay." onClick={toButton} /></div>}
      <Button variant="secondary" block className={g.deleteButton} disabled={busy} onClick={() => void stop()}>{busy ? 'Stopping…' : 'Stop and delete my chats'}</Button>
      {bad && <p className={g.errors} role="alert">We couldn’t check that it went through. Try again.</p>}
      <p className={s.stopNote}>One tap. Goals you saved stay.</p>
      <WhatIsSent />
    </div></Sheet>
  );
}

/** An ending: the title and first words on the sky, then the ways on. */
function End({ title, lead, quiet = false, onAbout, children }: { title: string; lead: ReactNode; quiet?: boolean; onAbout?: () => void; children: ReactNode }) {
  return <Page title={NAME} onAbout={onAbout} sky={<div role={quiet ? undefined : 'status'}><h2>{title}</h2><p>{lead}</p></div>}><div className={s.stack}>{children}</div></Page>;
}

/** Any way the coach can't go on: always with the ordinary goal editor one tap away. */
const Ended = ({ title, editor, onAbout, children }: { title: string; editor: string; onAbout?: () => void; children: ReactNode }) => (
  <End title={title} lead={children} quiet onAbout={onAbout}>
    <ButtonLink to={editor} block>Write my own goal</ButtonLink>
    <p className={s.under}><Link to="/goals" className={g.textLink}>Back to Goals</Link></p>
    <Quiet />
  </End>
);

const Stopped = ({ editor }: { editor: string }) => (
  <End title="You’ve stopped the coach" lead="We’ve deleted your chats, and nothing more is sent.">
    <ul className={s.shortFacts}>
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
    <div className={s.plain}>
      <p>{deleted ? 'We’ve deleted your chats with it, and kept only that you told us, and when.' : 'We couldn’t delete your chats just now. Go to You › Settings and tap Stop and delete my chats.'}</p>
      <p>A parent, or an adult you trust, can help you plan. {shut
        ? 'You’ve told us this twice, so the coach stays closed for you. If we got your age wrong, tell us in You › Settings › Report a problem.'
        : 'If we got your age wrong, you can open the coach and agree again.'}</p>
    </div>
    <ButtonLink to="/goals" block>Back to Goals</ButtonLink>
  </End>
);

function Saved({ month, goal, again, onAgain }: { month: string; goal: string; again: boolean; onAgain: () => void }) {
  const { starts } = goalChange(new Date(), month, undefined);
  return (
    <End title={`Saved to ${monthName(month)}, in shaa Allaah`} lead={`It starts on ${shortDay(starts)}. You’ll tick these actions on Today, like any other.`}>
      {/* Goals shows this month, so a goal for next month isn't there yet: open the goal itself. */}
      {month === monthStart(new Date()) ? <ButtonLink to="/goals" block>See my goals</ButtonLink> : <ButtonLink to={`/goals/${goal}/edit?month=${month}`} block>See this goal</ButtonLink>}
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

/** One calm line and two ways to reach a person. The links carry no words, and nothing is sent or kept. */
const Quiet = () => (
  <div className={s.person} role="group" aria-label={`Talk to ${DISTRESS_CONTACT.who}`}>
    <p><span>{QUIET[0]}</span> <span>{QUIET[1]}</span></p>
    <div>
      <a href={DISTRESS_CONTACT.whatsapp} target="_blank" rel="noopener noreferrer">WhatsApp</a>
      <a href={DISTRESS_CONTACT.call}>Call</a>
    </div>
  </div>
);

/** Written by us, never the model: plain and calm, with no picture. Danger now comes first, then the person Muheez chose. */
function Distress({ onDone, onAbout }: { onDone: () => void; onAbout: () => void }) {
  return (
    <Page title={NAME} onAbout={onAbout}><div className={s.stack} role="alert">
      <h2 className={s.lead}>Let’s leave the plan for now</h2>
      <p className={s.text}>What you wrote sounds very heavy, and you matter more than any goal. This coach is only an AI, so it isn’t the right help for this. Please talk to a person today.</p>
      <div className={s.danger}><Danger /></div>
      <Contact />
      <p className={s.text}>If {DISTRESS_CONTACT.who} doesn’t answer, talk to someone else you trust. Please don’t stay alone with this.</p>
      <TextButton onClick={onDone}>Close the coach</TextButton>
    </div></Page>
  );
}
