import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Button, ButtonLink, Sheet } from '../../components/ui';
import { MicIcon } from '../../components/ui/icons';
import { VoiceNotePlayer } from '../../components/ui/VoiceNotePlayer';
import { VoiceRecorder, type Recording } from '../../components/VoiceRecorder';
import { initials } from '../../lib/families';
import { pageForAyah } from '../../lib/quranIndex';
import { ANSWER_SECONDS, KEEP_DAYS, ayatIn, portionName, portionOk, recitationLine, type Listener, type Portion, type Recitation } from '../../lib/recitations';
import { SURAH_NAMES } from '../../lib/surahNames';
import r from './Recite.module.css';
import s from './Quran.module.css';

/**
 * RECITE-TO, part 1: the screens (plan: docs/engineering/recite-to-plan.md). A member records herself reciting a portion for
 * one person she chose, and that person listens and answers. Nobody else hears it. The portion's words are never shown here:
 * "Follow along" opens the reader, whose text comes from the source.
 * Muheez's rules for new Qur'an screens (Friday): buttons rounded like the cards, and shades, not lines, between items.
 */

/** The circle check's own words (Circle.tsx), so a rating reads the same in both places. */
const RATING = ['', 'Poor', 'Manageable', 'Strong · passed'] as const;
const short = (iso: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' }).format(new Date(iso));
const readerAt = (readerTo: string, p: Portion) => {
  const at = pageForAyah(`${p.surah}:${p.from}`);
  return at ? `${readerTo}?page=${at.page}&ayah=${encodeURIComponent(at.ayah)}` : readerTo;
};
const isGone = (i: Recitation) => i.status === 'removed' || i.status === 'deleted' || i.status === 'withdrawn';
const Face = ({ name }: { name: string }) => <span className={r.face} aria-hidden="true">{initials(name)}</span>;

function Item({ item, to, now }: { item: Recitation; to: string; now: number }) {
  return (
    <li>
      <Link className={r.item} to={to}>
        <Face name={item.other} />
        <span className={r.itemBody}>
          <b>{portionName(item.portion)}</b>
          <small>{item.mine ? `To ${item.other}` : `From ${item.other}`} · {recitationLine(item, now)}</small>
        </span>
        {!item.mine && item.status === 'waiting' && <span className={s.chip}>New</span>}
      </Link>
    </li>
  );
}

/** The list: what waits for her, then what she sent. The page's title says "Recite to someone"; the card doesn't again. */
export function ReciteList({ items, newTo, openTo, now = Date.now() }: { items: Recitation[]; newTo: string; openTo: (id: string) => string; now?: number }) {
  const toMe = items.filter((i) => !i.mine);
  const mine = items.filter((i) => i.mine);
  const waiting = toMe.filter((i) => i.status === 'waiting').length;
  return (
    <div className={`${s.body} ${r.page}`}>
      <section className={r.card} aria-label="Record a recitation">
        <p className={s.muted}>Record yourself reciting, and your buddy or a checker in your circle listens and answers. Only the person you choose can hear it.</p>
        <ButtonLink block to={newTo}>Record a recitation</ButtonLink>
      </section>
      {toMe.length > 0 && (
        <section className={s.block} aria-labelledby="to-me-h">
          <h2 id="to-me-h">{waiting ? `${waiting} waiting for you` : 'Sent to you'}</h2>
          <ul className={r.list}>{toMe.map((i) => <Item key={i.id} item={i} to={openTo(i.id)} now={now} />)}</ul>
        </section>
      )}
      <section className={s.block} aria-labelledby="mine-h">
        <h2 id="mine-h">Your recitations</h2>
        {mine.length === 0 ? <p className={s.muted}>Nothing sent yet.</p>
          : <ul className={r.list}>{mine.map((i) => <Item key={i.id} item={i} to={openTo(i.id)} now={now} />)}</ul>}
      </section>
      <p className={s.muted}>Recordings and voice answers are deleted {KEEP_DAYS} days after they’re sent. A checker’s written feedback stays.</p>
    </div>
  );
}

/** Recording one: who listens, the portion (from the Mushaf's own list, never typed), then the recorder. */
export function ReciteNew({ listeners, chosen, onSend, doneTo, circlesTo }: {
  listeners: Listener[];
  /** Who is chosen when the page opens. */
  chosen?: string;
  onSend: (to: Listener, portion: Portion, recording: Recording) => Promise<void>;
  /** Back to the list, once it's sent. */
  doneTo: string;
  /** Where she can find a Qur'an circle to join, when there's nobody to recite to. */
  circlesTo: string;
}) {
  const [to, setTo] = useState<Listener | null>(listeners.find((l) => l.id === chosen) ?? (listeners.length === 1 ? listeners[0]! : null));
  const [portion, setPortion] = useState<Portion>({ surah: 67, from: 1, to: 10 });
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const total = ayatIn(portion.surah);
  const pick = (next: Partial<Portion>) => setPortion((was) => {
    const p = { ...was, ...next };
    const max = ayatIn(p.surah);
    const from = Math.min(Math.max(1, p.from), max);
    return { surah: p.surah, from, to: Math.min(Math.max(from, p.to), max) };
  });
  if (listeners.length === 0) {
    return (
      <div className={`${s.body} ${r.page}`}>
        <section className={r.card} aria-label="Nobody to recite to yet">
          <p>There’s no one to recite to yet. Your buddy, or a checker in your Qur’an circle, will be here.</p>
          <ButtonLink block to={circlesTo}>Find a Qur’an circle</ButtonLink>
        </section>
      </div>
    );
  }
  if (sent) {
    return (
      <div className={`${s.body} ${r.page}`}>
        <section className={r.card} aria-label="Sent">
          <p role="status"><b>Sent to {sent}.</b> You’ll see here when they’ve listened.</p>
          <p className={s.muted}>{portionName(portion)}</p>
          <ButtonLink block to={doneTo}>Back to your recitations</ButtonLink>
        </section>
      </div>
    );
  }
  return (
    <div className={`${s.body} ${r.page}`}>
      <fieldset className={r.choices}>
        <legend><h2>Who listens?</h2></legend>
        {listeners.map((l) => (
          <label key={l.id} className={r.choice}>
            <input type="radio" name="listener" checked={to?.id === l.id} onChange={() => setTo(l)} />
            <Face name={l.first_name} />
            <span><b>{l.first_name}</b><small>{l.role === 'buddy' ? 'Your buddy' : `Checker in ${l.circle ?? 'your circle'}`}</small></span>
            <span className={r.tick} aria-hidden="true" />
          </label>
        ))}
      </fieldset>
      <fieldset className={`${r.portion} ${s.field}`}>
        <legend><h2>What are you reciting?</h2></legend>
        <label><span>Surah</span>
          <select value={portion.surah} onChange={(e) => pick({ surah: Number(e.target.value), from: 1, to: ayatIn(Number(e.target.value)) })}>
            {SURAH_NAMES.map((name, i) => <option key={name} value={i + 1}>{i + 1}. {name}</option>)}
          </select>
        </label>
        <div className={r.ayat}>
          <label><span>From ayah</span>
            <select value={portion.from} onChange={(e) => pick({ from: Number(e.target.value) })}>
              {Array.from({ length: total }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
            </select>
          </label>
          <label><span>To ayah</span>
            <select value={portion.to} onChange={(e) => pick({ to: Number(e.target.value) })}>
              {Array.from({ length: total - portion.from + 1 }, (_, i) => <option key={i} value={portion.from + i}>{portion.from + i}</option>)}
            </select>
          </label>
        </div>
      </fieldset>
      <section className={`${s.block} ${r.answer}`} aria-labelledby="record-h">
        <h2 id="record-h">Record {portionName(portion)}</h2>
        {to ? (
          <VoiceRecorder targetSeconds={60} minSeconds={10} maxSeconds={600} audience={`Only ${to.first_name} can hear this.`} sendError={error}
            onSend={async (recording) => {
              setError(null);
              if (!portionOk(portion)) { setError('Choose the ayat you recited.'); throw new Error('portion'); }
              try { await onSend(to, portion, recording); } catch (e) { setError('Your recitation wasn’t sent. Your recording is still here; try again.'); throw e; }
              setSent(to.first_name);
            }} />
        ) : <p className={s.muted}>Choose who listens first.</p>}
      </section>
    </div>
  );
}

export type Answer = { recording?: Recording; rating?: 1 | 2 | 3; feedback?: string };

/** A checker's answer: rating, note and one Send, with a voice answer added only if she wants one. */
function CheckerAnswer({ other, onAnswer, voiceOpen = false }: { other: string; onAnswer: (a: Answer) => Promise<void>; voiceOpen?: boolean }) {
  const [rating, setRating] = useState<1 | 2 | 3 | null>(null);
  const [voice, setVoice] = useState(voiceOpen);
  const [held, setHeld] = useState<{ recording: boolean; unsent: Recording | null }>({ recording: false, unsent: null });
  const [error, setError] = useState<string | null>(null);
  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const feedback = String(new FormData(e.currentTarget).get('feedback') ?? '').trim();
    try { await onAnswer({ rating: rating ?? undefined, feedback: feedback || undefined, recording: held.unsent ?? undefined }); }
    catch { setError(held.unsent ? 'Your answer wasn’t sent. Your voice answer is still here; try again.' : 'Your answer wasn’t sent. Try again.'); }
  }
  return (
    <form className={s.form} onSubmit={(e) => void send(e)}>
      <fieldset className={r.choices}>
        <legend className={s.muted}>How was it? Strong passes. Manageable or Poor means more revision.</legend>
        {([3, 2, 1] as const).map((n) => (
          <label key={n} className={r.choice}><input type="radio" name="rating" checked={rating === n} onChange={() => setRating(n)} /><span><b>{RATING[n]}</b></span><span className={r.tick} aria-hidden="true" /></label>
        ))}
      </fieldset>
      <label className={s.field}><span>A note for {other} (optional)</span><textarea name="feedback" maxLength={500} rows={3} /></label>
      {voice ? (
        <div className={r.voice}>
          <p className={s.muted}>Your voice answer, up to 2 minutes. It goes with your rating when you send.</p>
          <VoiceRecorder noSend targetSeconds={ANSWER_SECONDS} minSeconds={3} maxSeconds={ANSWER_SECONDS} audience={`Only ${other} can hear this.`}
            onSend={async () => undefined} onState={setHeld} />
        </div>
      ) : (
        <button type="button" className={r.addVoice} onClick={() => setVoice(true)}>
          <MicIcon size={20} aria-hidden="true" /><span>Add a voice answer</span><small>Optional</small>
        </button>
      )}
      {error && <p className={r.error} role="alert">{error}</p>}
      <Button block type="submit" disabled={!rating || held.recording}>{held.unsent ? 'Send rating and voice answer' : 'Send'}</Button>
    </form>
  );
}

/** One recitation, for her or for the listener. */
export function RecitationPage({ item, src, answerSrc, readerTo, againTo, onAnswer, onDelete, voiceOpen, now = Date.now() }: {
  item: Recitation;
  src: string | null;
  answerSrc?: string | null;
  readerTo: string;
  /** Where she records it again for someone else, when it wasn't heard. */
  againTo?: string;
  onAnswer?: (answer: Answer) => Promise<void>;
  onDelete?: () => Promise<void>;
  /** Pictures only: the checker's voice answer already open. */
  voiceOpen?: boolean;
  now?: number;
}) {
  const [asking, setAsking] = useState(false);
  const [sent, setSent] = useState(false);
  const gone = isGone(item);
  const canAnswer = !item.mine && onAnswer && !gone && item.status !== 'answered' && !sent;
  const answer = async (a: Answer) => { await onAnswer?.(a); setSent(true); };
  return (
    <div className={`${s.body} ${r.page}`}>
      <section className={r.head} aria-labelledby="portion-h">
        <h2 id="portion-h">{portionName(item.portion)}</h2>
        {/* The box below says what became of it; this line says only who and when. */}
        <p className={s.muted}>{item.mine ? `To ${item.other}` : `From ${item.other}`} · {short(item.sent_at)}{gone ? '' : ` · ${recitationLine(item, now)}`}</p>
      </section>
      {gone ? <p className={r.gone} role="status">{recitationLine(item, now)}</p>
        : <VoiceNotePlayer src={src} label={`the recitation of ${portionName(item.portion)}`} seconds={item.seconds} wide />}
      {item.mine && item.status === 'withdrawn' && againTo && <ButtonLink block to={againTo}>Record it for someone else</ButtonLink>}
      <ButtonLink variant="secondary" block to={readerAt(readerTo, item.portion)}>Follow along in the reader</ButtonLink>

      {item.answer && (
        <section className={`${s.block} ${r.card}`} aria-labelledby="answer-h">
          <h2 id="answer-h">{item.mine ? `${item.other}’s answer` : 'Your answer'}</h2>
          {item.answer.rating ? <p><b>{RATING[item.answer.rating]}</b></p> : null}
          {item.answer.feedback && <p className={r.feedback}>{item.answer.feedback}</p>}
          {item.answer.seconds ? (gone ? <p className={s.muted}>{item.status === 'removed' ? `Voice answer removed after ${KEEP_DAYS} days` : 'Voice answer deleted'}</p>
            : <VoiceNotePlayer src={answerSrc ?? null} label="the voice answer" seconds={item.answer.seconds} />) : null}
        </section>
      )}

      {canAnswer && (
        <section className={`${s.block} ${r.answer}`} aria-labelledby="reply-h">
          <h2 id="reply-h">Answer {item.other}</h2>
          {item.listener === 'checker' ? <CheckerAnswer other={item.other} onAnswer={answer} voiceOpen={voiceOpen} /> : <>
            <p className={s.muted}>Answer with your voice, up to 2 minutes.</p>
            <VoiceRecorder targetSeconds={ANSWER_SECONDS} minSeconds={3} maxSeconds={ANSWER_SECONDS} audience={`Only ${item.other} can hear this.`}
              onSend={(recording) => answer({ recording })} />
          </>}
        </section>
      )}
      {sent && <p className={r.gone} role="status">Sent. {item.other} will see it.</p>}

      {item.mine && !gone && onDelete && (
        <>
          <Button variant="secondary" block onClick={() => setAsking(true)}>Delete my recitation</Button>
          {asking && (
            <Sheet title="Delete your recitation?" closeLabel="Keep it" onClose={() => setAsking(false)}>
              <p>{item.other} won’t be able to hear it any more.{item.answer?.rating ? ' The written answer stays.' : ''}</p>
              <Button block onClick={() => void onDelete().then(() => setAsking(false))}>Delete it</Button>
            </Sheet>
          )}
        </>
      )}
    </div>
  );
}
