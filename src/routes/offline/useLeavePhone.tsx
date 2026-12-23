import { Suspense, lazy, useCallback, useEffect, useState, type ReactNode } from 'react';
import { signOut } from '../../lib/auth';
import { useOfflineNow } from '../../lib/offline/open/context';
import { savedMember } from '../../lib/offline/open/pass';
import type { WaitingItem } from '../../lib/offline/open/box';
import type { Unfinished } from '../../lib/offline/open/unfinished';
import type { MemberStore, Sender } from '../../lib/offline/types';

/** Seldom needed, and signing out is in the app's first download. Both are fetched when a page with the button opens. */
const sheetFile = () => import('./UnsentSheet');
const leaving = async () => (await Promise.all([import('../../lib/offline/open/leaving'), sheetFile()]))[0];
/** null: they can't be fetched, or not soon. Signing out must still work then. */
const FETCH_MS = 3000;
const soon = <T,>(what: Promise<T>): Promise<T | null> => Promise.race([what.catch(() => null), new Promise<null>((resolve) => { setTimeout(resolve, FETCH_MS, null); })]);
const leavingSoon = () => soon(leaving());
const UnsentSheet = lazy(() => sheetFile().then((m) => ({ default: m.UnsentSheet })));

/** How long signing out waits for unsent work to go. After that she decides. */
export const SEND_FIRST_MS = 8000;

/**
 * OFFLINE-5: signing out, for every button that does it. What's waiting is sent first; if some of it can't be, or
 * something was begun and not finished, she is told before anything is lost. Then her data comes off the phone.
 *
 * `leave(done)` starts it and `sheet` goes on the page. With the switch off it only signs out, as before.
 * `end` is another way to end the sign-in (Sign out everywhere); when that fails, `onFailed` hears of it and nothing is removed.
 */
type Leave = {
  leave: (done: () => void, onFailed?: (error: unknown) => void) => Promise<void>;
  /** The same without sending or asking first: for an account that is being deleted. */
  leaveNow: (done: () => void, onFailed?: (error: unknown) => void) => Promise<void>;
  busy: boolean;
  sheet: ReactNode;
};
export const useLeavePhone: (end?: () => Promise<void>) => Leave = import.meta.env.VITE_OFFLINE === 'true' ? useWithStore : useSignOutOnly;

function useSignOutOnly(end: () => Promise<void> = signOut): Leave {
  const [busy, setBusy] = useState(false);
  const leave: Leave['leave'] = async (done, onFailed) => {
    setBusy(true);
    try {
      await end();
      done();
    } catch (error) {
      if (!onFailed) throw error;
      onFailed(error);
    } finally {
      setBusy(false);
    }
  };
  return { leave, leaveNow: leave, busy, sheet: null };
}

type Held = { store: MemberStore; sender: Sender | null };

function useWithStore(end: () => Promise<void> = signOut): Leave {
  const { store: ready, sender, open } = useOfflineNow();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState<{ held: Held; left: WaitingItem[] | null; open: Unfinished[]; done: () => void; onFailed?: (error: unknown) => void } | null>(null);

  useEffect(() => { if (ready) void leaving().catch(() => undefined); }, [ready]);

  /** Her store. A quick tap comes before it's open, and "Reconnecting" never opens it: signing out then opens it itself. */
  const storeSoon = useCallback(async (): Promise<Held | null> => {
    if (ready) return { store: ready, sender };
    const member = savedMember();
    return member && open ? soon(open(member.id)) : null;
  }, [ready, sender, open]);

  const go = useCallback(async (held: Held | null, done: () => void, onFailed?: (error: unknown) => void) => {
    setBusy(true);
    try {
      const store = held?.store;
      const kit = store && await leavingSoon();
      // Without them, what's unsent stays on the phone for this member, and tidyPhone takes the copies off when the app
      // next opens.
      if (store && kit) await kit.leavePhone(store, end);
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
  }, [end]);

  /** What the server still doesn't have after a last try, or none. Fails when the phone can't say. */
  const trySending = useCallback(async ({ store, sender }: Held): Promise<WaitingItem[]> => {
    const { readBox } = await leaving();
    const waiting = async () => (await readBox(store)).waiting;
    if (!(await waiting()).length) return [];
    if (navigator.onLine && sender) {
      await Promise.race([sender.flush().catch(() => undefined), new Promise((resolve) => { setTimeout(resolve, SEND_FIRST_MS); })]);
    }
    return waiting();
  }, []);

  const leave = useCallback(async (done: () => void, onFailed?: (error: unknown) => void) => {
    setBusy(true);
    const held = await storeSoon();
    const kit = held && await leavingSoon();
    if (!held || !kit) { await go(held, done, onFailed); return; }
    // null: the store can't be read. That isn't "nothing waiting": she is told, and can still sign out.
    const left = await trySending(held).catch(() => null);
    const open = kit.unfinished(held.store.memberId);
    if (left === null || left.length || open.length) { setAsking({ held, left, open, done, onFailed }); setBusy(false); return; }
    await go(held, done, onFailed);
  }, [go, storeSoon, trySending]);

  const sheet = asking && (
    <Suspense>
      <UnsentSheet left={asking.left} open={asking.open} busy={busy}
        onStay={() => { if (!busy) setAsking(null); }}
        onTryAgain={() => void leave(asking.done, asking.onFailed)}
        onLeave={() => void go(asking.held, asking.done, asking.onFailed)} />
    </Suspense>
  );
  const leaveNow = useCallback(async (done: () => void, onFailed?: (error: unknown) => void) => { setBusy(true); await go(await storeSoon(), done, onFailed); }, [go, storeSoon]);
  return { leave, leaveNow, busy, sheet };
}
