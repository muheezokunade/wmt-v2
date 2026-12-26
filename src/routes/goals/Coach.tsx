import { useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Button, ButtonLink, Chip, ChipGroup, LoadError, Sheet, SubHeader, TextButton } from '../../components/ui';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { cleaned, distressed, underage } from '../../lib/coachText';
import { CoachApiContext, CoachError, coachKey, keepWords, keptWords, useCoach, type CoachFailure, type CoachSession, type CoachState } from '../../lib/coach';
import { coachMonth, type CoachPlan, type CoachReply } from '../../lib/coachPlan';
import { COACH_VERSION, DISTRESS_CONTACT, privateWords, REFER, REFUSED_CONTACT, STUCK, unreadWords } from '../../lib/coachWords';
import { goalChange, monthName, monthStart, shortDay, useGoals, type Goal } from '../../lib/goals';
import { notLoaded } from '../../lib/loaded';
import { LONGEST } from '../../lib/coachShape';
import { FOCUS } from '../../lib/starterPlan';
import { newId } from '../../lib/ticks';
import { useProfile } from '../../lib/you';
import { CoachPlanEditor } from './CoachPlan';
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
  const [saved, setSaved] = useState<{ month: string } | null>(null);
  const [young, setYoung] = useState<{ deleted: boolean; shut: boolean } | null>(null);
  const change = (patch: Partial<CoachState>) =>
    queryClient.setQueryData<CoachState>(coachKey(userId ?? ''), (now) => (now ? { ...now, ...patch } : now));

  const state = coach.data;
  const month = params.get('month') ?? coachMonth(profile?.time_zone);
  const editor = `/goals/new?month=${state?.session?.month ?? month}${out === '/goals/plan' ? '&from=plan' : ''}`;

  let body: ReactNode;
  if (stopped) body = <Stopped editor={editor} />;
  else if (young) body = <Young {...young} />;
  else if (saved) body = <Saved month={saved.month} onAgain={() => setSaved(null)} again={state?.open === true} />;
  else if (notLoaded(coach)) body = <LoadError what="the coach" reads={[coach]} />;
  else if (!state || !userId) body = <div aria-busy="true" style={{ minHeight: 240 }} />;
  else if (state.shut) body = <Young deleted shut />;
  else if (!state.open) body = <Ended title="The coach is closed for now" editor={editor}>You can still write a goal yourself. Everything else in WMT works as usual.</Ended>;
  else if (state.agreed !== COACH_VERSION) {
    body = state.full
      ? <Ended title="The coach is full for now" editor={editor}>We’re trying it with a small number of members first. We’ll open it to more soon.</Ended>
      : <Agreement editor={editor} onAgreed={() => change({ agreed: COACH_VERSION })} />;
  } else {
    body = (
      <Chat key={state.session?.id ?? 'new'} userId={userId} spaceId={space.id} month={state.session?.month ?? month} session={state.session} editor={editor}
        onStop={() => { keepWords(userId, ''); setStopped(true); change({ agreed: null, session: null }); }}
        onYoung={(how) => { keepWords(userId, ''); setYoung(how); if (how.deleted) change({ agreed: null, session: null, shut: how.shut, ...(how.shut ? { open: false } : {}) }); }}
        onSession={(session) => change({ session })}
        onSaved={(m) => { change({ session: null }); setSaved({ month: m }); }} />
    );
  }
  return (
    <>
      {!(state?.open && state.agreed === COACH_VERSION && !stopped && !saved && !young) && <SubHeader title="Plan with me" onBack={() => navigate(out)} />}
      {body}
    </>
  );
}

/** The first visit: what is sent, to whom, what isn't, and how to stop. Nothing is sent before they agree. */
function Agreement({ editor, onAgreed }: { editor: string; onAgreed: () => void }) {
  const api = useContext(CoachApiContext);
  const [adult, setAdult] = useState(false);
  const [yes, setYes] = useState(false);
  const [busy, setBusy] = useState(false);
  const [bad, setBad] = useState(false);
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
    <div className={g.body}>
      <h2 className={s.lead}>Say what you want. The coach helps you turn it into small daily actions.</h2>
      <p className={s.text}>It asks a few questions about your days, then suggests a few actions. You change what you like. Nothing is saved until you tap Save.</p>
      <h3 className={g.capsLabel}>Before you start</h3>
      <WhatIsSent />
      <label className={s.agree}>
        <input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} />
        <span>I’m 18 or older.</span>
      </label>
      <label className={s.agree}>
        <input type="checkbox" checked={yes} onChange={(e) => setYes(e.target.checked)} />
        <span>I agree that what I type here, including anything I say about my religion or my health, is sent to Anthropic outside Nigeria.</span>
      </label>
      {bad && <p className={g.errors} role="alert">That didn’t save. Check your connection and try again.</p>}
      <Button block disabled={!adult || !yes || busy} progress={busy ? 'busy' : undefined} onClick={() => void agree()}>{busy ? 'Starting…' : 'Agree and start'}</Button>
      <p className={s.under}><Link to={editor} className={g.textLink}>No thanks, I’ll write my own goal</Link></p>
    </div>
  );
}

function WhatIsSent() {
  return (
    <dl className={s.facts}>
      <dt>You’ll be talking to an AI, not a person</dt>
      <dd>It can be wrong, so check what it says. It doesn’t give religious rulings, or medical, legal or money advice.</dd>
      <dt>What is sent</dt>
      <dd>What you type here, the areas you pick, the titles of any goals you choose to include, and the most actions to suggest, which is lower if you already have many.</dd>
      <dt>Who gets it</dt>
      <dd>Anthropic, the company whose AI writes the replies. It’s outside Nigeria. It deletes messages within 30 days, except any its safety checks flag, which it can keep for up to 2 years.</dd>
      <dt>What WMT never adds</dt>
      <dd>Your name, email or phone number, your family or buddy, payments, missed or excused days, rants, voice notes or reflections. If you type any of these, we take out the emails, phone numbers and links we recognise. A name you type is sent. Please don’t type names or private health details.</dd>
      <dt>Who can read it in WMT</dt>
      <dd>Only you see it in WMT. Your group’s owner and admins can’t open it in the app. We delete each chat after 30 days.</dd>
      <dt>How to stop</dt>
      <dd>Tap About, then Stop, or go to You › Settings. We delete your chats at once and keep only the version you agreed to, and the dates you agreed and stopped. Copies in our encrypted backups go within 30 days. Goals you saved stay.</dd>
    </dl>
  );
}

const FAILED: Record<Exclude<CoachFailure, 'today' | 'resting' | 'closed' | 'not_agreed' | 'ended'>, string> = {
  network: 'We couldn’t reach the coach. What you typed is still here.',
  server: 'The coach couldn’t answer that. What you typed is still here.',
  slow: 'That was a lot at once. Wait a minute, then send it again.',
  not_signed_in: 'Your sign-in has run out. Please sign in again. What you typed is still here.',
};

function Chat({ userId, spaceId, month, session, editor, onStop, onYoung, onSession, onSaved }: {
  userId: string; spaceId: string; month: string; session: CoachSession | null; editor: string;
  onStop: () => void; onYoung: (how: { deleted: boolean; shut: boolean }) => void; onSession: (session: CoachSession | null) => void; onSaved: (month: string) => void;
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
  const goals = useGoals(spaceId, userId, monthStart(new Date()));
  const nextGoals = useGoals(spaceId, userId, month, month !== monthStart(new Date()));
  const mine = month === monthStart(new Date()) ? goals.data ?? [] : [...(nextGoals.data ?? []), ...(goals.data ?? []).filter((a) => !nextGoals.data?.some((b) => b.title === a.title))];

  const turns = session?.turns ?? [];
  const last = turns[turns.length - 1]?.reply;
  // The newest plan, even when they went on to ask something else: it's never lost.
  const planAt = turns.reduce((at, turn, i) => (turn.reply.kind === 'plan' ? i : at), -1);
  const planned = planAt >= 0 ? turns[planAt]!.reply : null;
  const plan: CoachPlan | null = planned?.kind === 'plan' ? planned.plan : null;
  const [back, setBack] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const newest = useRef<HTMLParagraphElement>(null);
  const count = turns.length;
  useEffect(() => {
    if (count || sending || aside) end.current?.scrollIntoView?.({ block: 'end' });
  }, [count, sending, aside]);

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
      const answer = await api.ask({ spaceId, sessionId: session?.id ?? null, turnId: turn.id, month, areas, goalIds: included, text: clean });
      again.current = null;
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

  const header = (title: string, back: () => void) => (
    <SubHeader title={title} subline="An AI, not a person. It can be wrong." onBack={back} action={{ label: 'About', onClick: () => setAbout(true) }} />
  );
  const sheet = about && <About onClose={() => setAbout(false)} onStopped={onStop} />;
  const wrap = (title: string, children: ReactNode, back = () => navigate('/goals')) => <div className={s.page}>{header(title, back)}{children}{sheet}</div>;

  if (hurting || last?.kind === 'distress') return wrap('Plan with me', <Distress onDone={() => void leave().then(() => navigate('/today'))} />);
  if (failed === 'today') return wrap('Plan with me', <Ended title="That’s all for today" editor={editor}>You’ve used today’s time with the coach. It’s back tomorrow, and this chat will be here. What you typed is kept too.</Ended>);
  if (failed === 'resting') return wrap('Plan with me', <Ended title="The coach is resting" editor={editor}>It has reached its limit for this month, for everyone. It opens again on {shortDay(nextFirst())}. What you typed is kept.</Ended>);
  if (failed === 'closed' || failed === 'not_agreed') return wrap('Plan with me', <Ended title="The coach is closed for now" editor={editor}>You can still write a goal yourself. Everything else in WMT works as usual.</Ended>);
  if (plan && session && (last?.kind === 'plan' ? !talking : back)) {
    return wrap('Your plan', (
      <CoachPlanEditor key={planAt} plan={plan} say={planned?.kind === 'plan' ? planned.say : ''} month={month} userId={userId} spaceId={spaceId} sessionId={session.id} turn={planAt + 1}
        already={(month === monthStart(new Date()) ? goals.data : nextGoals.data)?.flatMap((goal) => goal.actions.map((a) => a.title)) ?? []}
        canTalk={session.turns_left > 0} onTalk={() => { setBack(false); setTalking(true); }} onDrop={() => void leave()} onSaved={() => onSaved(month)} />
    ));
  }

  const over = failed === 'ended' || (session !== null && session.turns_left <= 0);
  const first = turns.length === 0 && !sending;
  const quick = last?.kind === 'ask' && !sending ? last.choices : [];
  return (
    <div className={s.page}>
      {header('Plan with me', () => (talking ? setTalking(false) : navigate('/goals')))}
      <div className={`${g.body} ${s.chat}`}>
        {first && <Start areas={areas} onAreas={setAreas} goals={mine} included={included} onIncluded={setIncluded} month={month} />}
        <ol className={s.turns} aria-label="Your chat with the coach">
          {turns.map((turn, i) => (
            <li key={turn.id}>
              <p className={s.said}><span className={s.hidden}>You: </span>{turn.said}</p>
              <div className={s.reply}>
                <span className={s.who}>Coach</span>
                <p ref={i === turns.length - 1 ? newest : undefined}>{replyWords(turn.reply)}</p>
                {turn.reply.kind === 'refer' && turn.reply.about === 'refused' && <p className={s.unsafe}>{REFUSED_CONTACT} <strong>{contact.who}</strong>, {contact.how}</p>}
              </div>
            </li>
          ))}
          {sending && (
            <li>
              <p className={s.said}><span className={s.hidden}>You: </span>{sending.text}</p>
              <div className={s.reply}><span className={s.who}>Coach</span><p className={s.thinking}>Thinking<span aria-hidden="true">…</span></p></div>
            </li>
          )}
          {aside && <li><div className={s.reply}><span className={s.who}>Coach</span><p>{aside}</p></div></li>}
        </ol>
        <div ref={end} className={s.end} />
      </div>
      <p className={s.hidden} role="status">{sending ? 'The coach is thinking.' : aside ? `Coach: ${aside}` : last ? `Coach: ${replyWords(last)}` : ''}</p>
      <div className={`${g.saveBar} ${s.composer}`} data-save-bar="">
        {over ? (
          <>
            <p className={s.note}>{plan ? 'That’s the end of this chat. Your plan is still here.' : 'That’s the end of this chat. Start again and your first message is kept, or write the goal yourself.'}</p>
            {plan && <div className={s.first}><Button block onClick={() => setBack(true)}>See your plan</Button></div>}
            <Button block variant={plan ? 'secondary' : undefined} onClick={() => void leave([turns[0]?.said, text.trim()].filter(Boolean).join('\n').slice(0, LONGEST))}>Start again</Button>
            <p className={s.under}><Link to={editor} className={g.textLink}>Write my own goal</Link></p>
          </>
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); void send(text); }}>
            {failed && (
              <div className={s.failed} role="alert">
                <p>{FAILED[failed as keyof typeof FAILED] ?? FAILED.server}</p>
                <Link to={editor} className={g.inlineLink}>Write the goal myself</Link>
              </div>
            )}
            {plan && !talking && !sending && <p className={s.toPlan}><TextButton onClick={() => setBack(true)}>See your plan</TextButton></p>}
            {last?.kind === 'stuck' && !sending && !failed && <p className={s.toPlan}><Link to={editor} className={g.textLink}>Write the goal myself</Link></p>}
            {quick.length > 0 && (
              <div className={s.quick} role="group" aria-label="Quick answers">
                {quick.map((choice) => <button key={choice} type="button" className={s.quickOne} onClick={() => void send(choice)}>{choice}</button>)}
              </div>
            )}
            <label className={first ? s.ask : s.hidden} htmlFor="coach-words">{first ? 'What do you want, and what are your days like?' : 'Your answer'}</label>
            <div className={s.box}>
              <textarea id="coach-words" className={g.input} rows={first ? 3 : 2} maxLength={LONGEST} value={sending ? '' : text} disabled={Boolean(sending)}
                placeholder={first ? 'e.g. I want to read more. I work 8 to 6 and I’m tired at night.' : 'Type your answer'} onChange={(e) => type(e.target.value)} />
              <Button type="submit" disabled={!text.trim() || Boolean(sending)}>{failed ? 'Try again' : 'Send'}</Button>
            </div>
            {session && <p className={s.left}>{session.turns_left === 1 ? '1 more answer in this chat' : `Up to ${session.turns_left} more answers in this chat`}</p>}
          </form>
        )}
      </div>
      {sheet}
    </div>
  );
}

const replyWords = (reply: CoachReply): string => {
  if (reply.kind === 'refer') return REFER[reply.about === 'refused' ? 'other' : reply.about];
  if (reply.kind === 'stuck') return STUCK;
  return reply.kind === 'ask' || reply.kind === 'plan' ? reply.say : '';
};
/** Muheez's choice. Until then the gap shows, and the coach stays closed in production. */
const contact = DISTRESS_CONTACT ?? { who: '[The person to contact]', how: '[Muheez chooses who, and how to reach them]' };
const nextFirst = () => new Date(new Date().getFullYear(), new Date().getMonth() + 1, 1);

function Start({ areas, onAreas, goals, included, onIncluded, month }: {
  areas: string[]; onAreas: (areas: string[]) => void; goals: Goal[]; included: string[]; onIncluded: (ids: string[]) => void; month: string;
}) {
  const flip = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  return (
    <>
      <h2 className={s.lead}>What would you like to work on in {monthName(month)}?</h2>
      <ChipGroup label="Areas">
        {FOCUS.map((f) => <Chip key={f.id} selected={areas.includes(f.id)} onClick={() => onAreas(flip(areas, f.id))}>{f.label}</Chip>)}
      </ChipGroup>
      {goals.length > 0 && (
        <>
          <h3 className={g.capsLabel}>Tell the coach about these goals?</h3>
          <p className={g.help}>Only the titles you tick are sent. It helps the coach not to repeat them.</p>
          <div className={g.actionsCard}>
            {goals.map((goal) => (
              <label key={goal.id} className={s.include}>
                <input type="checkbox" checked={included.includes(goal.id)} onChange={() => onIncluded(flip(included, goal.id))} />
                <span>{goal.title}</span>
              </label>
            ))}
          </div>
        </>
      )}
    </>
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
    <Sheet title="About the coach" closeLabel="Close" onClose={onClose}>
      <Button variant="secondary" block className={g.deleteButton} disabled={busy} onClick={() => void stop()}>{busy ? 'Stopping…' : 'Stop and delete my chats'}</Button>
      {bad && <p className={g.errors} role="alert">That didn’t go through, so nothing was deleted. Check your connection and try again.</p>}
      <p className={s.stopNote}>One tap. Goals you saved stay.</p>
      <WhatIsSent />
    </Sheet>
  );
}

/** Any way the coach can't go on: always with the ordinary goal editor one tap away. */
function Ended({ title, editor, children }: { title: string; editor: string; children: ReactNode }) {
  return (
    <div className={`${g.body} ${s.ended}`}>
      <h2 className={s.lead}>{title}</h2>
      <p className={s.text}>{children}</p>
      <ButtonLink to={editor} block>Write my own goal</ButtonLink>
      <p className={s.under}><Link to="/goals" className={g.textLink}>Back to Goals</Link></p>
    </div>
  );
}

function Stopped({ editor }: { editor: string }) {
  return (
    <div className={`${g.body} ${s.ended}`} role="status">
      <h2 className={s.lead}>You’ve stopped the coach</h2>
      <p className={s.text}>We’ve deleted your chats, and nothing more is sent. Copies in our encrypted backups go within 30 days. Goals you saved are still yours.</p>
      <p className={s.text}>Anthropic deletes its copy within 30 days too, unless its safety checks flagged it. If you come back, we’ll ask you to agree again.</p>
      <ButtonLink to={editor} block>Write my own goal</ButtonLink>
      <p className={s.under}><Link to="/goals" className={g.textLink}>Back to Goals</Link></p>
    </div>
  );
}

/** Written by us. They told the coach they're under 18. `shut`: for the second time, so it stays closed until somebody checks. */
function Young({ deleted, shut }: { deleted: boolean; shut: boolean }) {
  return (
    <div className={`${g.body} ${s.ended}`} role="status">
      <h2 className={s.lead}>The coach is for adults</h2>
      <p className={s.text}>You said you’re under 18, so the coach stops here and nothing more is sent. {deleted
        ? 'We’ve deleted your chats with it, and kept only that you told us, and when.' : 'We couldn’t delete your chats just now. Go to You › Settings and tap Stop and delete my chats.'}</p>
      <p className={s.text}>A parent, or an adult you trust, can help you plan. {shut
        ? 'You’ve told us this twice, so the coach stays closed for you. If we got your age wrong, tell us in You › Settings › Report a problem.'
        : 'If we got your age wrong, you can open the coach and agree again.'}</p>
      <ButtonLink to="/goals" block>Back to Goals</ButtonLink>
    </div>
  );
}

function Saved({ month, again, onAgain }: { month: string; again: boolean; onAgain: () => void }) {
  const { starts } = goalChange(new Date(), month, undefined);
  return (
    <div className={`${g.body} ${s.ended}`} role="status">
      <h2 className={s.lead}>Saved to {monthName(month)}, in shaa Allaah</h2>
      <p className={s.text}>It starts on {shortDay(starts)}. You’ll tick these actions on Today, like any other.</p>
      <ButtonLink to="/goals" block>See my goals</ButtonLink>
      {again && <p className={s.under}><TextButton onClick={onAgain}>Plan another goal</TextButton></p>}
    </div>
  );
}

/** Written by us, never the model. The person to contact is Muheez's choice: until then the gap shows, and the coach stays off. */
function Distress({ onDone }: { onDone: () => void }) {
  return (
    <div className={`${g.body} ${s.ended}`} role="alert">
      <h2 className={s.lead}>Let’s leave the plan for now</h2>
      <p className={s.text}>What you wrote sounds very heavy, and you matter more than any goal. This coach is only an AI, so it isn’t the right help for this. Please talk to a person today.</p>
      <div className={s.contact}>
        <strong>{contact.who}</strong><span>{contact.how}</span>
      </div>
      <p className={s.text}>If you may be in danger now, go to someone near you, or to the nearest hospital, and don’t stay alone.</p>
      <Button block variant="secondary" onClick={onDone}>Close the coach</Button>
    </div>
  );
}
