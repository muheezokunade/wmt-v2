import { Button, HoldButton, Sheet } from '../../components/ui';
import { useNoConnection } from '../../lib/offline/open/context';
import type { WaitingItem } from '../../lib/offline/open/box';
import { dayText, itemName, unsentText, unsentTitle } from '../../lib/offline/open/words';
import s from './Offline.module.css';

/** "3 things haven't been sent": what they are, and what signing out now would do. */
export function UnsentSheet({ left, busy, onStay, onTryAgain, onLeave }: {
  /** null: this phone couldn't say. */
  left: WaitingItem[] | null; busy: boolean; onStay: () => void; onTryAgain: () => void; onLeave: () => void;
}) {
  const offline = useNoConnection();
  const SHOWN = 4;
  return (
    <Sheet title={left ? unsentTitle(left.length) : 'We couldn’t check what’s been sent'} closeLabel="Stay signed in" onClose={onStay}>
      <p className={s.lead}>{left ? unsentText(left.length, offline) : 'Something you did may still be only on this phone. If you sign out now, it’s lost.'}</p>
      {left && <ul className={s.items}>
        {left.slice(0, SHOWN).map((w) => (
          <li key={w.id}>
            <span className={s.name}>{itemName(w)}</span>
            <span className={s.note}>{dayText(w.day)}</span>
          </li>
        ))}
        {left.length > SHOWN && <li><span className={s.note}>and {left.length - SHOWN} more</span></li>}
      </ul>}
      <div className={s.actions}>
        {(!offline || !left) && <Button block disabled={busy} onClick={onTryAgain}>{!left ? 'Check again' : busy ? 'Sending…' : 'Try sending again'}</Button>}
        <HoldButton block variant="soft" disabled={busy} onConfirm={onLeave}>{left ? `Sign out and lose ${left.length === 1 ? 'it' : 'them'}` : 'Sign out anyway'}</HoldButton>
      </div>
    </Sheet>
  );
}
