import { useId, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../ui';
import { extensionMessage, myExtensionKey, requestExtension, useMyExtension, type ExtensionKind } from '../../lib/extensions';
import s from './AskForMoreTime.module.css';

const day = (at: string, timeZone: string) =>
  new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone }).format(new Date(at));

/**
 * D-20 (Dec-52): "Ask for more time" on an open donation or a membership renewal, with a reason,
 * before the deadline. Shows where the latest request stands.
 */
export function AskForMoreTime({ kind, target, deadline, timeZone, onDecided }: {
  kind: ExtensionKind;
  target: string;
  /** The current deadline: asking is only offered before it. */
  deadline: string;
  timeZone: string;
  onDecided?: () => void;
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

  const status = !r ? null
    : r.status === 'pending' ? 'You asked for more time. The owner will answer before the deadline.'
    : r.status === 'approved' ? `More time given: now due ${day(r.new_due_at!, timeZone)}.${r.note ? ` “${r.note}”` : ''}`
    : r.status === 'declined' ? `Your request for more time was declined. Still due ${day(r.deadline, timeZone)}.${r.note ? ` “${r.note}”` : ''}`
    : 'No answer came before the deadline, so it stood.';
  const canAsk = before && r?.status !== 'pending';
  if (!status && !canAsk) return null;

  return (
    <section className={s.box} aria-labelledby={id + '-h'}>
      <h2 id={id + '-h'}>More time</h2>
      {status && <p className={s.status} role="status">{status}</p>}
      {canAsk && !open && (
        <Button variant="secondary" block onClick={() => setOpen(true)}>Ask for more time</Button>
      )}
      {canAsk && open && (
        <>
          <label className={s.label} htmlFor={id + '-reason'}>Why do you need more time?</label>
          <textarea id={id + '-reason'} className={s.textarea} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          <div className={s.actions}>
            <Button disabled={busy || reason.trim().length < 3} onClick={() => void send()}>{busy ? 'Sending…' : 'Send request'}</Button>
            <Button variant="secondary" disabled={busy} onClick={() => { setOpen(false); setError(null); }}>Cancel</Button>
          </div>
        </>
      )}
      {error && <p className={s.error} role="alert">{error}</p>}
    </section>
  );
}
