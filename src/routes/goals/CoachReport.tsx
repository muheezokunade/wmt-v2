import { useContext, useId, useState } from 'react';
import { Button, FieldHelp, Sheet } from '../../components/ui';
import { CoachApiContext, ReportError, type CoachTurn, type ReportFailure } from '../../lib/coach';
import { LINE_LONGEST, REPORT_REASONS, reportable, reportText, type ReportReason } from '../../lib/coachReport';
import { cleaned, distressed, underage } from '../../lib/coachText';
import { DISTRESS_CONTACT } from '../../lib/coachWords';
import g from './Goals.module.css';
import s from './Coach.module.css';

const FAILED: Record<ReportFailure, string> = {
  network: 'We couldn’t send that. Check your connection and try again.',
  server: 'That didn’t go through. Please try again.',
  not_signed_in: 'Your sign-in has run out. Please sign in again, then send it.',
  today: 'You’ve sent 10 today, so this one didn’t go. You can send it tomorrow.',
  gone: 'That chat isn’t here any more, so nothing was sent.',
  changed: 'WMT has been updated. Close the app and open it again, then send this.',
};
const WHO = DISTRESS_CONTACT.who;

/** COACH-REPORT: under each answer the model wrote. Nothing is sent before they tap Send, and the answer itself only if they tick it. */
export function ReportAnswer({ turn, spaceId, sent, onSent, onHurting, onYoung }: {
  turn: CoachTurn; spaceId: string; sent: boolean; onSent: () => void; onHurting: () => void; onYoung: () => void;
}) {
  const [opened, setOpened] = useState(false);
  if (!reportable(turn.reply)) return null;
  return (
    <>
      {sent ? <p className={s.told}>You told {WHO} about this answer.</p>
        : <button type="button" className={s.report} aria-haspopup="dialog" onClick={() => setOpened(true)}>This answer isn’t right</button>}
      {opened && <ReportSheet turn={turn} spaceId={spaceId} onClose={() => setOpened(false)} onSent={onSent}
        onHurting={() => { setOpened(false); onHurting(); }} onYoung={() => { setOpened(false); onYoung(); }} />}
    </>
  );
}

function ReportSheet({ turn, spaceId, onClose, onSent, onHurting, onYoung }: {
  turn: CoachTurn; spaceId: string; onClose: () => void; onSent: () => void; onHurting: () => void; onYoung: () => void;
}) {
  const api = useContext(CoachApiContext);
  const field = useId();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [line, setLine] = useState('');
  const [withAnswer, setWithAnswer] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<ReportFailure | null>(null);
  const [done, setDone] = useState(false);
  const answer = reportText(turn.reply);
  const typed = line.trim();
  const clean = cleaned(typed).text;

  async function send() {
    if (!reason) return;
    // As in the chat: heard here first, with nothing sent or kept.
    if (distressed(typed)) return onHurting();
    if (underage(typed)) return onYoung();
    setBusy(true);
    setFailed(null);
    try {
      const result = await api.report({ spaceId, turnId: turn.id, reason, line: clean || null, answer: withAnswer ? answer : null });
      if (result === 'distress') return onHurting();
      if (result === 'minor') return onYoung();
      setDone(true);
      onSent();
    } catch (error) {
      setFailed(error instanceof ReportError ? error.reason : 'server');
    }
    setBusy(false);
  }

  if (done) {
    return (
      <Sheet title="Thank you" closeLabel="Close" closeRow onClose={onClose}><div className={`${s.look} ${s.stack}`} role="status">
        <p className={s.text}>{WHO} will read it, and it helps us make the coach better.</p>
        {reason === 'religion' && <p className={s.text}>For the right answer, please ask a scholar or an imam you trust.</p>}
      </div></Sheet>
    );
  }
  return (
    <Sheet title="What’s wrong with it?" closeLabel="Cancel" closeRow onClose={onClose}><div className={`${s.look} ${s.stack}`}>
      <div role="radiogroup" className={s.reasons} aria-label="What’s wrong with it?">
        {REPORT_REASONS.map((r) => (
          <label key={r.id} className={s.include}>
            <input type="radio" name={field} checked={reason === r.id} onChange={() => setReason(r.id)} />
            <span>{r.label}</span>
          </label>
        ))}
      </div>
      <div>
        <FieldHelp label={<label className={g.capsLabel} htmlFor={`${field}-line`}>Anything to add?</label>}
          help={`Say in a few words what was wrong. ${WHO} reads it. You can leave it empty, and please leave out names and private details.`} />
        <textarea id={`${field}-line`} className={`${g.input} ${s.line}`} rows={2} maxLength={LINE_LONGEST} value={line} placeholder="You can leave this empty." onChange={(e) => setLine(e.target.value)} />
        {typed !== '' && clean !== typed && !distressed(typed) && (
          <p className={s.sends}>{clean ? <>We took something private out. This is what goes: “{clean}”</> : 'That’s private, or we couldn’t read it, so it won’t be sent.'}</p>
        )}
      </div>
      {answer && (
        <div className={s.exact}>
          <label className={s.agree}>
            <input type="checkbox" checked={withAnswer} onChange={(e) => setWithAnswer(e.target.checked)} />
            <span>Send this answer too, so {WHO} can read it. It may repeat something you told the coach.</span>
          </label>
          {withAnswer && <blockquote>{answer}</blockquote>}
        </div>
      )}
      <div className={s.notes}>
        <p className={s.sends}>What you typed in the chat isn’t sent. We won’t show your name, so we can’t write back. If you’d like an answer, <a href={DISTRESS_CONTACT.whatsapp} target="_blank" rel="noopener noreferrer">message {WHO} on WhatsApp</a>.</p>
        <p className={s.sends}>Only a few people have the coach for now, so {WHO} may still guess it was you.</p>
      </div>
      {failed && <p className={g.errors} role="alert">{FAILED[failed]}</p>}
      <Button block disabled={!reason || busy} progress={busy ? 'busy' : undefined} onClick={() => void send()}>{busy ? 'Sending…' : 'Send'}</Button>
    </div></Sheet>
  );
}
