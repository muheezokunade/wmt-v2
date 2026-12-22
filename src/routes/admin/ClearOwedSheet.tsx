import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button, Sheet } from '../../components/ui';
import { useSpace } from '../../app/space';
import { clearErrorMessage, clearMissedDay, queueKey, type QueueItem } from '../../lib/adminMissed';
import { naira } from '../../lib/missed';
import { shortDay } from './missedWords';
import s from './Admin.module.css';
import u from './UndoMissed.module.css';

/** CLEAR-OWED (Muheez, 22 Dec): an admin clears what a missed day asks for, before anybody has sent anything. */
export function ClearOwedSheet({ name, items, onClose, onDone }: { name: string; items: QueueItem[]; onClose: () => void; onDone: (words: string) => void }) {
  const space = useSpace();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { member_id: member, day } = items[0]!;

  async function clear() {
    setBusy(true);
    setError(null);
    try {
      await clearMissedDay(space.id, member, day);
      await queryClient.invalidateQueries({ queryKey: queueKey(space.id) });
      onDone(`Cleared. Nothing more is owed for ${name}'s missed day on ${shortDay(day)}.`);
    } catch (err) {
      setError(clearErrorMessage(err));
      setBusy(false);
    }
  }

  return (
    <Sheet title={`Clear ${shortDay(day)} for ${name}?`} onClose={onClose} closeLabel="Not now">
      <p className={s.itemLine}>This clears:</p>
      <ul className={u.list}>
        {items.map((i) => (
          <li key={i.id}>
            {i.kind === 'donation' ? `${name}'s ${naira(i.amount_kobo ?? 0)} donation` : i.kind === 'buddy_note' ? `The buddy voice note from ${i.owner.first_name ?? 'their buddy'}` : `${name}'s voice note`}
            {i.status === 'submitted' ? ' (sent, so it’s confirmed)' : ''}
          </li>
        ))}
      </ul>
      <p className={s.itemLine}>Nobody has to send anything for that day, and they’re told it’s cleared. It still shows as a missed day.</p>
      {error && <p className={s.errors} role="alert">{error}</p>}
      <div className={u.action}>
        <Button block disabled={busy} onClick={() => void clear()}>{busy ? 'Clearing…' : 'Clear it'}</Button>
      </div>
    </Sheet>
  );
}
