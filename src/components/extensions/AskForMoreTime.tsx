import { useEffect, useId, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button, FieldHelp } from '../ui';
import { extensionMessage, myExtensionKey, requestExtension, useMyExtension, type ExtensionKind } from '../../lib/extensions';
import { deadlineWords } from '../../lib/membership';
import { LongText } from '../../components/LongText';
import { overLong } from '../../lib/longWords';
import { Fold } from '../../components/ui/Fold';
import s from './AskForMoreTime.module.css';

const day = (at: string, timeZone: string) =>
  new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone }).format(new Date(at));

/**
 * D-20 (Dec-52): "Ask for more time" on an open donation or a membership renewal, with a reason,
 * before the deadline. Shows where the latest request stands.
 */
export function AskForMoreTime({ kind, target, deadline, timeZone, onDecided, intro, className }: {
  kind: ExtensionKind;
  target: string;
  /** The current deadline: asking is only offered before it. */
  deadline: string;
  timeZone: string;
  /** Asked, or answered: the deadline on the screen may have moved. */
  onDecided?: () => void;
  /** Said above the button: what asking does, and who answers. */
  intro?: string;
  className?: string | undefined;
}) {
  const queryClient = useQueryClient();
  const latest = useMyExtension(kind, target);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = useId();
  const before = Date.parse(deadline) > Date.now();
  const r = latest.data;

  // The owner answered while this screen was open: load the new deadline too.
  const waiting = useRef(false);
  const answered = useRef(onDecided);
  answered.current = onDecided;
  useEffect(() => {
    if (waiting.current && r && r.status !== 'pending') answered.current?.();
    waiting.current = r?.status === 'pending';
  }, [r]);

  async function send() {
    setBusy(true);
    setError(null);
    try {
      await requestExtension(kind, target, reason.trim());
      await queryClient.invalidateQueries({ queryKey: myExtensionKey(target) });
      setOpen(false);
      setReason('');
      onDecided?.();
    } catch (err) {
      setError(extensionMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const note = r?.note ? ` “${r.note}”` : '';
  const status = !r || r.status === 'closed' ? null
    : r.status === 'pending' ? 'You asked for more time. The owner will answer before the deadline.'
    : r.status === 'approved' ? `More time given: ${before ? 'now due' : 'it was due'} ${kind === 'renewal' ? `by ${deadlineWords(r.new_due_at!, timeZone)}` : day(r.new_due_at!, timeZone)}.${note}`
    : r.status === 'declined' ? `Your request for more time was declined. ${before ? 'Still due' : 'It was due'} ${kind === 'renewal' ? `by ${deadlineWords(r.deadline, timeZone)}` : day(r.deadline, timeZone)}.${note}`
    : 'No answer came before the deadline, so it stood.';
  // Not before we know whether she's asked already. If that can't load, she can still ask: the server checks.
  const canAsk = before && !latest.isPending && r?.status !== 'pending';
  if (!status && !canAsk) return null;

  return (
    <section className={s.box + (className ? ' ' + className : '')} aria-labelledby={id + '-h'}>
      <h2 id={id + '-h'}>More time</h2>
      {status && <p className={s.status} role="status"><Fold>{status}</Fold></p>}
      {canAsk && !open && intro && <p className={s.status}>{intro}</p>}
      {canAsk && !open && (
        <Button variant="secondary" block onClick={() => setOpen(true)}>Ask for more time</Button>
      )}
      {canAsk && open && (
        <>
          <FieldHelp label={<label className={s.label} htmlFor={id + '-reason'}>Why do you need more time?</label>}
            help="Tell the owner why. Only the owner decides, and if they agree, they pick the new date. Until they answer, the deadline stays as it is. You can ask before the deadline." />
          <LongText id={id + '-reason'} className={s.textarea} value={reason} onChange={(e) => setReason(e.target.value)} />
          <div className={s.actions}>
            <Button disabled={busy || reason.trim().length < 3 || overLong(reason) > 0} onClick={() => void send()}>{busy ? 'Sending…' : 'Send request'}</Button>
            <Button variant="secondary" disabled={busy} onClick={() => { setOpen(false); setError(null); }}>Cancel</Button>
          </div>
        </>
      )}
      {error && <p className={s.error} role="alert">{error}</p>}
    </section>
  );
}
