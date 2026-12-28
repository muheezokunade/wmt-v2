import { useState, type ReactNode } from 'react';
import { Button, ButtonLink, TextLink } from '../../components/ui';
import { comeBackMessage, comeBackSmall, comeBackWords } from '../../lib/comeBack';
import type { ComeBackInfo } from '../../lib/today';
import s from './ComeBack.module.css';

/**
 * COME-BACK: the card the day after a miss, in place of "You missed yesterday", with its deadline and buttons. When ticking
 * is blocked by something overdue, Today shows that alert instead (it wins, as before). After their first tick of the day
 * it is the small card from the next time Today opens, never during the visit, so nothing under it moves (TICK-STILL).
 */
export type ComeBackNote = { text: string; label: string; to: string };

/** They send it themselves: the phone's own share sheet, or WhatsApp where there's none. Nothing is sent from here. */
async function sendLine(text: string) {
  if (navigator.share) {
    try { await navigator.share({ text }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; }
  }
  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
}

export function ComeBack({ info, today, standard, small, note, see, sleptOff, buddy }: {
  info: ComeBackInfo;
  today: string;
  standard: number;
  /** A tick was already in when Today opened: the small card. */
  small: boolean;
  /** What the missed day still asks, and its deadline: stays on the small card too. */
  note: ComeBackNote | null;
  see: string | null;
  sleptOff: ReactNode;
  /** Their buddy's first name, or null: no message button. */
  buddy: string | null;
}) {
  const [writing, setWriting] = useState(false);
  const [line, setLine] = useState(() => (buddy ? comeBackMessage(buddy) : ''));
  const words = comeBackWords(info, today, standard);
  if (!words) return null;
  const start = info.state === 'waiting' && info.kept === 0 ? info.start : info.state === 'missed' ? info.start : null;
  const owed = note && (
    <>
      <div className={s.actions}><ButtonLink to={note.to}>{note.label}</ButtonLink></div>
      <p className={s.foot}>{note.text}</p>
    </>
  );
  const smallLine = small ? comeBackSmall(info) : null;
  if (smallLine) {
    return (
      <section className={`${s.card} ${s.small}`} aria-label="Your streak" data-come-back="">
        <p className={s.smallLine}>{smallLine}</p>
        {owed}
      </section>
    );
  }
  const message = buddy && (info.state === 'waiting' || info.state === 'ended' || info.state === 'missed');
  return (
    <section className={s.card} aria-label={info.state === 'back' ? 'Your streak' : 'After a missed day'} data-come-back="">
      <h2 className={s.title}>{words.title}</h2>
      <p className={s.text}>{words.text}</p>
      {words.dots && (
        <ol className={s.days} aria-label={`Day ${words.dots.findIndex((d) => d.kind === 'today') + 1 || 3} of 3`}>
          {words.dots.map((d) => (
            <li key={d.n} className={`${s.day} ${d.kind === 'kept' ? s.kept : d.kind === 'today' ? s.today : ''}`}>
              <span className={s.dot} aria-hidden="true">
                {d.kind === 'kept'
                  ? <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M6 12.5l4 4 8-9" /></svg>
                  : d.n}
              </span>
              <span>{d.kind === 'kept' ? <><span className={s.sr}>Kept, </span>{d.label}</> : d.label}</span>
            </li>
          ))}
        </ol>
      )}
      {words.rule && <p className={s.rule}>{words.rule}</p>}
      {start && (
        <div className={s.start}>
          <p className={s.smallLabel}>Start with one</p>
          <p className={s.startTitle}>{start.title}</p>
          {start.why && <p className={s.why}>You wrote: “{start.why}”</p>}
        </div>
      )}
      {(note || message) && (
        <div className={s.actions}>
          {note && <ButtonLink to={note.to}>{note.label}</ButtonLink>}
          {message && !writing && <Button variant="secondary" onClick={() => setWriting(true)}>Message {buddy}</Button>}
        </div>
      )}
      {writing && buddy && (
        <div className={s.write}>
          <label className={s.smallLabel} htmlFor="come-back-line">To {buddy}. Change it as you like; nothing is sent until you send it.</label>
          <textarea id="come-back-line" className={s.line} rows={3} value={line} onChange={(e) => setLine(e.target.value)} />
          <div className={s.actions}>
            <Button variant="secondary" onClick={() => void sendLine(line)}>Send</Button>
            <Button variant="soft" onClick={() => setWriting(false)}>Not now</Button>
          </div>
        </div>
      )}
      {(note || see || sleptOff) && (
        <div className={s.foot}>
          {note && <p className={s.footText}>{note.text}</p>}
          {see && <TextLink className={s.see} to={`missed/${see}`}>See what happened</TextLink>}
          {sleptOff}
        </div>
      )}
    </section>
  );
}
