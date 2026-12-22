import { Button, HoldButton, Sheet } from '../../components/ui';
import { useNoConnection } from '../../lib/offline/open/context';
import type { WaitingItem } from '../../lib/offline/open/box';
import type { Unfinished } from '../../lib/offline/open/unfinished';
import { bothText, dayText, itemName, unfinishedName, unfinishedText, unfinishedTitle, unsentText, unsentTitle } from '../../lib/offline/open/words';
import s from './Offline.module.css';

/** "3 things haven't been sent": what they are, and what signing out now would do. */
export function UnsentSheet({ left, open, busy, onStay, onTryAgain, onLeave }: {
  /** null: this phone couldn't say. */
  left: WaitingItem[] | null;
  /** Begun and not sent: trying again doesn't help these. */
  open: Unfinished[]; busy: boolean; onStay: () => void; onTryAgain: () => void; onLeave: () => void;
}) {
  const offline = useNoConnection();
  const SHOWN = 4;
  const waits = left?.length ?? 0;
  const count = waits + open.length;
  const items = [
    ...(left ?? []).map((w) => ({ key: w.id, name: itemName(w), day: w.day })),
    ...open.map((u) => ({ key: `${u.kind} ${u.day}`, name: unfinishedName(u.kind), day: u.day })),
  ];
  const title = waits ? unsentTitle(count) : unfinishedTitle(count);
  const text = !waits ? unfinishedText(count) : open.length ? bothText(offline) : unsentText(count, offline);
  return (
    <Sheet title={left ? title : 'We couldn’t check what’s been sent'} closeLabel="Stay signed in" onClose={onStay}>
      <p className={s.lead}>{left ? text : 'Something you did may still be only on this phone. If you sign out now, it’s lost.'}</p>
      {left && <ul className={s.items}>
        {items.slice(0, SHOWN).map((i) => (
          <li key={i.key}>
            <span className={s.name}>{i.name}</span>
            <span className={s.note}>{dayText(i.day)}</span>
          </li>
        ))}
        {count > SHOWN && <li><span className={s.note}>and {count - SHOWN} more</span></li>}
      </ul>}
      <div className={s.actions}>
        {(!left || (waits > 0 && !offline)) && <Button block disabled={busy} onClick={onTryAgain}>{!left ? 'Check again' : busy ? 'Sending…' : 'Try sending again'}</Button>}
        <HoldButton block variant="soft" disabled={busy} onConfirm={onLeave}>{left ? `Sign out and lose ${count === 1 ? 'it' : 'them'}` : 'Sign out anyway'}</HoldButton>
      </div>
    </Sheet>
  );
}
