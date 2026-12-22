import { useCallback, useState, type ReactNode } from 'react';
import { Button, HoldButton, Sheet } from '../../components/ui';
import { signOut } from '../../lib/auth';
import { useNoConnection, useOfflineNow } from '../../lib/offline/open/context';
import { leavePhone } from '../../lib/offline/open/leave';
import { readBox, type WaitingItem } from '../../lib/offline/open/box';
import { dayText, itemName, unsentText, unsentTitle } from '../../lib/offline/open/words';
import s from './Offline.module.css';

/** How long signing out waits for unsent work to go. After that she decides. */
export const SEND_FIRST_MS = 8000;

/**
 * OFFLINE-5: signing out, for every button that does it. What's waiting is sent first; if some of it can't be, she is
 * told before anything is lost. Then her data comes off the phone.
 *
 * `leave(done)` starts it and `sheet` goes on the page. With the switch off it only signs out, as before.
 * `end` is another way to end the sign-in (Sign out everywhere); when that fails, `onFailed` hears of it and nothing is removed.
 */
export function useLeavePhone(end: () => Promise<void> = signOut): {
  leave: (done: () => void, onFailed?: (error: unknown) => void) => Promise<void>;
  busy: boolean;
  sheet: ReactNode;
} {
  const { store, sender } = useOfflineNow();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState<{ left: WaitingItem[] | null; done: () => void; onFailed?: (error: unknown) => void } | null>(null);

  const go = useCallback(async (done: () => void, onFailed?: (error: unknown) => void) => {
    setBusy(true);
    try {
      if (store) await leavePhone(store, end);
      else await end();
      setAsking(null);
      done();
    } catch (error) {
      setAsking(null);
      if (!onFailed) throw error;
      onFailed(error);
    } finally {
      setBusy(false);
    }
  }, [store, end]);

  /** What the server still doesn't have after a last try, or none. Fails when the phone can't say. */
  const trySending = useCallback(async (): Promise<WaitingItem[]> => {
    if (!store) return [];
    const waiting = async () => (await readBox(store)).waiting;
    if (!(await waiting()).length) return [];
    if (navigator.onLine && sender) {
      await Promise.race([sender.flush().catch(() => undefined), new Promise((resolve) => { setTimeout(resolve, SEND_FIRST_MS); })]);
    }
    return waiting();
  }, [store, sender]);

  const leave = useCallback(async (done: () => void, onFailed?: (error: unknown) => void) => {
    setBusy(true);
    // null: the store can't be read. That isn't "nothing waiting": she is told, and can still sign out.
    const left = await trySending().catch(() => null);
    if (left === null || left.length) { setAsking({ left, done, onFailed }); setBusy(false); return; }
    await go(done, onFailed);
  }, [go, trySending]);

  const sheet = asking && (
    <UnsentSheet left={asking.left} busy={busy}
      onStay={() => { if (!busy) setAsking(null); }}
      onTryAgain={() => void leave(asking.done, asking.onFailed)}
      onLeave={() => void go(asking.done, asking.onFailed)} />
  );
  return { leave, busy, sheet };
}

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
