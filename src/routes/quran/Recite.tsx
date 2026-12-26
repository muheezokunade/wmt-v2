import { useState, type FormEvent } from 'react';
import { Button, ButtonLink, Row, Sheet } from '../../components/ui';
import { VoiceNotePlayer } from '../../components/ui/VoiceNotePlayer';
import { VoiceRecorder, type Recording } from '../../components/VoiceRecorder';
import { pageForAyah } from '../../lib/quranIndex';
import { ANSWER_SECONDS, KEEP_DAYS, ayatIn, portionName, portionOk, recitationLine, type Listener, type Portion, type Recitation } from '../../lib/recitations';
import { SURAH_NAMES } from '../../lib/surahNames';
import r from './Recite.module.css';
import s from './Quran.module.css';

/**
 * RECITE-TO, part 1: the screens (plan: docs/engineering/recite-to-plan.md). A member records herself reciting a portion for
 * one person she chose, and that person listens and answers. Nobody else hears it. The portion's words are never shown here:
 * "Follow along" opens the reader, whose text comes from the source.
 */

/** The circle check's own words (Circle.tsx), so a rating reads the same in both places. */
const RATING = ['', 'Poor', 'Manageable', 'Strong · passed'] as const;
const short = (iso: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' }).format(new Date(iso));
const readerAt = (readerTo: string, p: Portion) => {
  const at = pageForAyah(`${p.surah}:${p.from}`);
  return at ? `${readerTo}?page=${at.page}&ayah=${encodeURIComponent(at.ayah)}` : readerTo;
};

/** The list: what she sent, and what was sent to her. */
export function ReciteList({ items, newTo, openTo, now = Date.now() }: { items: Recitation[]; newTo: string; openTo: (id: string) => string; now?: number }) {
  const toMe = items.filter((i) => !i.mine);
  const mine = items.filter((i) => i.mine);
  const waiting = toMe.filter((i) => i.status === 'waiting').length;
  return (
    <div className={s.body}>
      <section className={r.intro} aria-labelledby="recite-h">
        <h2 id="recite-h">Recite to someone</h2>
        <p className={s.muted}>Record yourself reciting, and your buddy or a checker in your circle listens and answers. Only the person you choose can hear it.</p>
        <ButtonLink block to={newTo}>Record a recitation</ButtonLink>
      </section>
      {toMe.length > 0 && (
        <section className={s.block} aria-labelledby="to-me-h">
          <h2 id="to-me-h">{waiting ? `${waiting} waiting for you` : 'Sent to you'}</h2>
          {toMe.map((i) => <Row key={i.id} to={openTo(i.id)} chevron title={portionName(i.portion)} subline={`From ${i.other} · ${recitationLine(i, now)}`}
            value={i.status === 'waiting' ? <span className={s.chip}>New</span> : undefined} />)}
        </section>
      )}
      <section className={s.block} aria-labelledby="mine-h">
        <h2 id="mine-h">Your recitations</h2>
        {mine.length === 0 ? <p className={s.muted}>Nothing sent yet.</p>
          : mine.map((i) => <Row key={i.id} to={openTo(i.id)} chevron title={portionName(i.portion)} subline={`To ${i.other} · ${recitationLine(i, now)}`} />)}
      </section>
      <p className={s.muted}>Recordings and voice answers are deleted {KEEP_DAYS} days after they’re sent. A checker’s written feedback stays.</p>
    </div>
  );
}

/** Recording one: who listens, the portion (from the Mushaf's own list, never typed), then the recorder. */
export function ReciteNew({ listeners, onSend }: { listeners: Listener[]; onSend: (to: Listener, portion: Portion, recording: Recording) => Promise<void> }) {
  const [to, setTo] = useState<Listener | null>(listeners.length === 1 ? listeners[0]! : null);
  const [portion, setPortion] = useState<Portion>({ surah: 67, from: 1, to: 10 });
  const [error, setError] = useState<string | null>(null);
  const total = ayatIn(portion.surah);
  const pick = (next: Partial<Portion>) => setPortion((was) => {
    const p = { ...was, ...next };
    const max = ayatIn(p.surah);
    const from = Math.min(Math.max(1, p.from), max);
    return { surah: p.surah, from, to: Math.min(Math.max(from, p.to), max) };
  });
  if (listeners.length === 0) {
    return <div className={s.body}><p>There’s no one to recite to yet. When you have a buddy, or a checker in your Qur’an circle, they’ll be here.</p></div>;
  }
  return (
    <div className={s.body}>
      <fieldset className={r.choices}>
        <legend><h2>Who listens?</h2></legend>
        {listeners.map((l) => (
          <label key={l.id} className={r.choice}>
            <input type="radio" name="listener" checked={to?.id === l.id} onChange={() => setTo(l)} />
            <span><b>{l.first_name}</b><small>{l.role === 'buddy' ? 'Your buddy' : `Checker in ${l.circle ?? 'your circle'}`}</small></span>
          </label>
        ))}
      </fieldset>
      <fieldset className={`${r.portion} ${s.field}`}>
        <legend><h2>What are you reciting?</h2></legend>
        <label className={r.surah}><span>Surah</span>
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
        <p className={s.muted} aria-live="polite">{portionName(portion)}</p>
      </fieldset>
      <section className={s.block} aria-labelledby="record-h">
        <h2 id="record-h">Record it</h2>
        {to ? (
          <VoiceRecorder targetSeconds={60} minSeconds={10} maxSeconds={600} audience={`Only ${to.first_name} can hear this.`} sendError={error}
            onSend={async (recording) => {
              setError(null);
              if (!portionOk(portion)) { setError('Choose the ayat you recited.'); throw new Error('portion'); }
              try { await onSend(to, portion, recording); } catch (e) { setError('Your recitation wasn’t sent. Your recording is still here; try again.'); throw e; }
            }} />
        ) : <p className={s.muted}>Choose who listens first.</p>}
      </section>
    </div>
  );
}

/** One recitation, for her or for the listener. */
export function RecitationPage({ item, src, answerSrc, readerTo, againTo, onAnswer, onDelete, now = Date.now() }: {
  item: Recitation;
  /** Where she records it again for someone else, when it wasn't heard. */
  againTo?: string;
  src: string | null;
  answerSrc?: string | null;
  readerTo: string;
  onAnswer?: (answer: { recording?: Recording; rating?: 1 | 2 | 3; feedback?: string }) => Promise<void>;
  onDelete?: () => Promise<void>;
  now?: number;
}) {
  const [asking, setAsking] = useState(false);
  const [rating, setRating] = useState<1 | 2 | 3 | null>(null);
  const [sent, setSent] = useState(false);
  const gone = item.status === 'removed' || item.status === 'deleted' || item.status === 'withdrawn';
  const canAnswer = !item.mine && onAnswer && !gone && item.status !== 'answered' && !sent;
  async function written(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const feedback = String(new FormData(e.currentTarget).get('feedback') ?? '').trim();
    await onAnswer?.({ rating: rating ?? undefined, feedback: feedback || undefined });
    setSent(true);
  }
  return (
    <div className={s.body}>
      <section className={r.head} aria-labelledby="portion-h">
        <h2 id="portion-h">{portionName(item.portion)}</h2>
        <p className={s.muted}>{item.mine ? `To ${item.other}` : `From ${item.other}`} · {short(item.sent_at)} · {recitationLine(item, now)}</p>
      </section>
      {gone ? <p className={r.gone} role="status">{recitationLine(item, now)}</p>
        : <VoiceNotePlayer src={src} label={`the recitation of ${portionName(item.portion)}`} seconds={item.seconds} wide />}
      {item.mine && item.status === 'withdrawn' && againTo && <ButtonLink block to={againTo}>Record it for someone else</ButtonLink>}
      <ButtonLink variant="secondary" block to={readerAt(readerTo, item.portion)}>Follow along in the reader</ButtonLink>

      {item.answer && (
        <section className={s.block} aria-labelledby="answer-h">
          <h2 id="answer-h">{item.mine ? `${item.other}’s answer` : 'Your answer'}</h2>
          {item.answer.rating ? <p><b>{RATING[item.answer.rating]}</b></p> : null}
          {item.answer.feedback && <p className={r.feedback}>{item.answer.feedback}</p>}
          {item.answer.seconds ? (gone ? <p className={s.muted}>{item.status === 'removed' ? `Voice answer removed after ${KEEP_DAYS} days` : 'Voice answer deleted'}</p>
            : <VoiceNotePlayer src={answerSrc ?? null} label="the voice answer" seconds={item.answer.seconds} />) : null}
        </section>
      )}

      {canAnswer && (
        <section className={s.block} aria-labelledby="reply-h">
          <h2 id="reply-h">Answer {item.other}</h2>
          {item.listener === 'checker' && (
            <form className={s.form} onSubmit={(e) => void written(e)}>
              <fieldset className={r.choices}>
                <legend className={s.muted}>How was it? Strong passes. Manageable or Poor means more revision.</legend>
                {([1, 2, 3] as const).map((n) => (
                  <label key={n} className={r.choice}><input type="radio" name="rating" checked={rating === n} onChange={() => setRating(n)} /><span><b>{RATING[n]}</b></span></label>
                ))}
              </fieldset>
              <label className={s.field}><span>A note for {item.other} (optional)</span><textarea name="feedback" maxLength={500} rows={3} /></label>
              <Button block type="submit" disabled={!rating}>Send rating</Button>
            </form>
          )}
          <p className={s.muted}>{item.listener === 'checker' ? 'Or answer with your voice, up to 2 minutes.' : 'Answer with your voice, up to 2 minutes.'}</p>
          <VoiceRecorder targetSeconds={ANSWER_SECONDS} minSeconds={3} maxSeconds={ANSWER_SECONDS} audience={`Only ${item.other} can hear this.`}
            onSend={async (recording) => { await onAnswer({ recording }); setSent(true); }} />
        </section>
      )}
      {sent && <p role="status">Sent. {item.other} will see it.</p>}

      {item.mine && !gone && onDelete && (
        <>
          <Button variant="secondary" block onClick={() => setAsking(true)}>Delete my recitation</Button>
          {asking && (
            <Sheet title="Delete your recitation?" closeLabel="Keep it" onClose={() => setAsking(false)}>
              <p>{item.other} won’t be able to hear it any more. {item.answer?.rating ? 'The written answer stays.' : ''}</p>
              <Button block onClick={() => void onDelete().then(() => setAsking(false))}>Delete it</Button>
            </Sheet>
          )}
        </>
      )}
    </div>
  );
}
