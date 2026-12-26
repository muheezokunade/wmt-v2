import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { AuthState } from '../../auth/context';
import { freshAccessToken, type AuthUser } from '../../auth/session';
import type { MemberStore } from '../types';
import type { Held, KeepSending } from './OfflineOpen';
import type { OpenOffline } from './kit';
import { openPass } from './pass';

/** Connected, but Today hasn't come after this long: the copy is shown meanwhile. The same wait as "Reconnecting" (SESS-01). */
export const SLOW_OPEN_MS = 4000;
/** Opened from the copy and connected: how often the sign-in is tried again. */
const TRY_AGAIN_MS = 15_000;

/** Knows Today's data, so it's fetched only when a copy is shown or kept. */
const copies = () => import('./copy');
const mayOpen = (userId: string) => () => openPass()?.id === userId;

type Work = {
  open: OpenOffline;
  keepSending?: KeepSending;
  auth: AuthState;
  offline: boolean;
  /** The app is held at "reconnecting" and nothing has been tried yet: this member's copy may open. */
  candidate: AuthUser | null;
  opened: AuthUser | null | undefined;
  setOpened: (user: AuthUser | null | undefined) => void;
  memberId: string | null;
  held: Held | null;
  setHeld: (held: Held | null) => void;
};

/** What OfflineOpen does, apart from what the first screen needs from it. Shows nothing. */
export function OfflineWork({ open, keepSending, auth, offline, candidate, opened, setOpened, memberId, held, setHeld }: Work) {
  const client = useQueryClient();
  const signedIn = auth.status === 'signed-in' ? auth.user.id : null;
  const store = held?.store ?? null;
  const fromCopy = !signedIn && Boolean(opened);

  // The member's store and its sender, open for as long as she is the member here.
  useEffect(() => {
    if (!memberId) return undefined;
    let here = true;
    let stop = () => {};
    void open(memberId).then(({ store, sender }) => {
      if (!here) return;
      const stopSending = keepSending ? keepSending(memberId, client) : sender.start();
      const stopHearing = store.subscribe((event) => { if (event.type === 'cleared') setHeld(null); });
      stop = () => { stopSending(); stopHearing(); };
      setHeld({ store, sender });
    }).catch(() => undefined);
    return () => { here = false; stop(); setHeld(null); };
  }, [open, memberId, keepSending, client, setHeld]);

  useEffect(() => {
    if (!candidate || opened !== undefined || !store) return undefined;
    let here = true;
    const settle = (user: AuthUser | null) => { if (here) setOpened(user); };
    void copies().then(({ showCopies }) => showCopies(store, client, () => here && mayOpen(candidate.id)())).then((shown) => settle(shown ? candidate : null), () => settle(null));
    return () => { here = false; };
  }, [opened, candidate, store, client, setOpened]);

  // The server has answered. Signed in: everything shown from the copy is read again. Ended: nothing of hers stays on the screen.
  const wasOpened = useRef(false);
  useEffect(() => { if (opened) wasOpened.current = true; }, [opened]);
  useEffect(() => {
    if (auth.status !== 'signed-in' && auth.status !== 'signed-out') return;
    if (wasOpened.current) {
      wasOpened.current = false;
      if (auth.status === 'signed-out') client.clear();
      else void client.invalidateQueries();
    }
    setOpened(undefined);
    void import('./leaving').then((m) => m.tidyPhone(open)).catch(() => undefined); // Not in the first download, and not urgent.
  }, [auth.status, signedIn, client, open, setOpened]);

  // Signed in, but the first read is slow or can't get out: show the copy meanwhile. The same pass is needed.
  useEffect(() => {
    if (!signedIn || !store) return undefined;
    const timer = window.setTimeout(() => {
      // Never put over what the server has sent.
      void copies().then(({ showCopies }) => showCopies(store, client, mayOpen(signedIn))).catch(() => undefined);
    }, offline ? 0 : SLOW_OPEN_MS);
    return () => window.clearTimeout(timer);
  }, [signedIn, offline, client, store]);

  // Opened from the copy: try the sign-in again when the connection is back, without reloading the page under her.
  useEffect(() => {
    if (!fromCopy) return undefined;
    const check = () => {
      // The days can run out, or another tab can sign out, while this one is open.
      if (!openPass()) { client.clear(); setOpened(null); return; }
      if (navigator.onLine) void freshAccessToken().catch(() => undefined);
    };
    const onVisible = () => { if (document.visibilityState === 'visible') check(); };
    const timer = window.setInterval(check, TRY_AGAIN_MS);
    window.addEventListener('online', check);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', check);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [fromCopy, client, setOpened]);

  useKeepCopies(signedIn ? store : null);
  return null;
}

/** Keeps the copies up to date while she is signed in. */
function useKeepCopies(store: MemberStore | null) {
  const client = useQueryClient();
  useEffect(() => {
    if (!store) return undefined;
    let stop: (() => void) | null = null;
    let here = true;
    void copies().then(({ keepCopies }) => { if (here) stop = keepCopies(store, client); }, () => undefined);
    return () => { here = false; stop?.(); };
  }, [client, store]);
}
