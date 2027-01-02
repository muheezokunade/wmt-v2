import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button, Sheet } from '../../components/ui';
import { useSpace } from '../../app/space';
import { useAuth } from '../../lib/auth';
import { clearErrorMessage, clearMissedDay, itemState, leftWords, owedWords, settleInQueue, type QueueItem } from '../../lib/adminMissed';
import { formatDateTimeIn } from '../../lib/time';
import { shortDay } from './missedWords';
import s from './Admin.module.css';

const first = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

/**
 * CLEAR-OWED (Muheez, 22 Dec): an admin clears what a missed day asks for, before anybody has sent anything. CLEAR-SOME
 * (Muheez, 23 Dec): all of it, or only what they leave ticked; the rest stays owed.
 */
export function ClearOwedSheet({ name, items, own, onClose, onDone }: {
  name: string; items: QueueItem[]; /** The admin's own part of that day, which another admin clears. */ own: QueueItem[]; onClose: () => void; onDone: (words: string) => void;
}) {
  const space = useSpace();
  const userId = useAuth().user?.id ?? null;
  const queryClient = useQueryClient();
  const [off, setOff] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The button goes off while it sends, and the browser drops the focus: after a failure the keyboard is back on it.
  const foot = useRef<HTMLDivElement>(null);
  useEffect(() => { if (error) foot.current?.querySelector('button')?.focus(); }, [error]);
  const { member_id: member, day } = items[0]!;
  const chosen = items.filter((i) => !off.includes(i.id));
  const left = leftWords([...items.filter((i) => off.includes(i.id)), ...own], userId);

  async function clear() {
    setBusy(true);
    setError(null);
    try {
      await clearMissedDay(space.id, member, day, off.length ? chosen.map((i) => i.id) : undefined);
      settleInQueue(queryClient, space.id, chosen.map((i) => i.id), 'cleared');
      onDone(left ? `Cleared for ${shortDay(day)}: ${chosen.map((i) => owedWords(i, userId)).join(', ')}. ${left}` : `Cleared. Nothing more is owed for ${name}’s missed day on ${shortDay(day)}.`);
    } catch (err) {
      setError(clearErrorMessage(err));
      setBusy(false);
    }
  }

  return (
    <Sheet title={`Clear ${shortDay(day)} for ${name}?`} onClose={onClose} closeLabel="Not now">
      {items.length > 1 && <p className={s.itemLine}>Untick anything that should still be done.</p>}
      <ul className={s.pickList} aria-label="What to clear">
        {items.map((i) => (
          <li key={i.id}>
            <label className={s.check}>
              <input type="checkbox" checked={!off.includes(i.id)} disabled={busy}
                onChange={(e) => { setError(null); setOff(e.target.checked ? off.filter((id) => id !== i.id) : [...off, i.id]); }} />
              <span className={s.pickWords}>
                <span>{first(owedWords(i, userId))}</span>
                <span className={s.muted}>{i.status === 'submitted' ? 'Sent, so it’s confirmed' : itemState(i) === 'overdue' ? 'Overdue' : `Due ${formatDateTimeIn(new Date(i.due_at), i.owner.time_zone)}`}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      {/* Only the button stays in view (and why it failed): with more in the foot, large text hid what it clears. */}
      <div ref={foot} className={s.pickFoot} data-stick>
        {error && <p className={s.errors} role="alert">{error}</p>}
        <Button block disabled={busy || chosen.length === 0} onClick={() => void clear()}>
          {busy ? 'Clearing…' : items.length === 1 ? 'Clear it' : chosen.length === items.length ? `Clear all ${items.length}` : `Clear ${chosen.length} of ${items.length}`}
        </Button>
      </div>
      <p className={`${s.itemLine} ${s.pickAfter}`} role="status">
        {chosen.length === 0 ? 'Tick what to clear.' : left || 'Nobody has to send anything for that day, and they’re told it’s cleared. It still shows as a missed day.'}
      </p>
    </Sheet>
  );
}
