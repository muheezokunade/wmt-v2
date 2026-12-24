import { useState, type FormEvent } from 'react';
import { Button, Sheet, VoiceNote, Failure } from '../../components/ui';
import { initials } from '../../lib/families';
import type { FamilyPost } from '../../lib/familySpace';
import type { HideDo } from '../../lib/community';
import { formatTimeIn } from '../../lib/time';
import { HIDDEN_WORDS, hideWords, useHiding } from '../feed/useHiding';
import s from './FamilySpace.module.css';

/** The family chat, oldest first. HIDE: someone else's message has ··· to report it, and for an admin to hide it. */
export function FamilyMessages({ posts, me, names, dayOf, zone, canHide, onPlay, onReport, onModerate }: {
  posts: FamilyPost[];
  me: string;
  names: Map<string, string>;
  dayOf: (at: Date) => string;
  zone?: string;
  /** Owners and admins. A moderator hides a family's message from the queue, once it's reported. */
  canHide: boolean;
  onPlay: (fileId: string) => void;
  onReport: (id: string, reason: string) => Promise<void>;
  onModerate: (id: string, act: HideDo) => Promise<void>;
}) {
  const hiding = useHiding('family', posts, onModerate);
  const [open, setOpen] = useState<FamilyPost | null>(null);
  const [reporting, setReporting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState('');
  const [sent, setSent] = useState(false);
  const nameOf = (p: FamilyPost) => names.get(p.author_id ?? '') ?? 'Former member';
  const close = () => { setOpen(null); setReporting(false); setFailed(''); };

  async function report(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!open) return;
    const reason = String(new FormData(event.currentTarget).get('reason') ?? '').trim();
    if (reason.length < 2) return;
    setBusy(true);
    setFailed('');
    try {
      await onReport(open.id, reason);
      setSent(true);
      close();
    } catch (e) {
      setFailed(e instanceof Error && e.message === 'already_reviewed' ? 'An admin or moderator has already looked at your report and left it up.' : 'Couldn’t send your report. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <ol className={s.posts}>
        {hiding.rows.map((p, i, all) => {
          const at = new Date(p.created_at);
          const day = dayOf(at);
          const before = all[i - 1];
          const mine = p.author_id === me;
          const from = nameOf(p);
          const undo = hiding.undo(p.id);
          return (
            <li key={p.id} className={p.kind === 'prompt' ? s.promptRow : mine ? `${s.post} ${s.mine}` : s.post}>
              {(!before || dayOf(new Date(before.created_at)) !== day) && <h3 className={s.day}>{day}</h3>}
              {undo ?? (
                <>
                  {p.kind !== 'prompt' && !mine && <span className={s.face} aria-hidden="true">{initials(from === 'Former member' ? null : from)}</span>}
                  <div className={p.kind === 'prompt' ? s.prompt : s.bubble}>
                    <span className={s.postHead}>
                      <strong>{p.kind === 'prompt' ? 'WMT check-in' : from}</strong>
                      <time dateTime={p.created_at}>{formatTimeIn(at, zone)}</time>
                    </span>
                    {p.hidden_at && <strong className={s.postBody}>{HIDDEN_WORDS}</strong>}
                    {p.body && <span className={s.postBody}>{p.body}</span>}
                    {p.voice_file_id && !p.hidden_at && (
                      <VoiceNote from={mine ? 'you' : from === 'Former member' ? 'your family' : from} seconds={p.voice?.duration_seconds ?? 30} onPlay={() => onPlay(p.voice_file_id as string)} />
                    )}
                  </div>
                  {p.kind !== 'prompt' && !mine && (
                    <button type="button" className={s.more} aria-label={`Options for ${from}’s message, ${formatTimeIn(at, zone)}`} onClick={() => { setSent(false); setOpen(p); }}>···</button>
                  )}
                </>
              )}
            </li>
          );
        })}
      </ol>
      <p role="status" className={s.said}>{sent && 'Report sent. An admin or moderator will look at it.'}</p>
      {open && (
        <Sheet title={reporting ? 'Report this message' : `${nameOf(open)}’s message`} closeLabel={reporting ? 'Cancel' : 'Close'} onClose={close}>
          {reporting ? (
            <form className={s.report} onSubmit={(e) => void report(e)}>
              <label htmlFor="family-reason">Reason for reporting</label>
              <small id="family-reason-h">The group’s owner, admins and moderators will see your reason and this message. Your family isn’t told.</small>
              <textarea id="family-reason" name="reason" aria-describedby="family-reason-h" minLength={2} maxLength={500} required />
              {failed && <Failure>{failed}</Failure>}
              <Button type="submit" block disabled={busy}>Send report</Button>
            </form>
          ) : (
            <div className={s.report}>
              <Button variant="secondary" block onClick={() => setReporting(true)}>Report message</Button>
              {canHide && <Button variant="secondary" block onClick={() => { hiding.ask(open); close(); }}>{hideWords('family')}</Button>}
            </div>
          )}
        </Sheet>
      )}
      {hiding.sheet}
    </>
  );
}
