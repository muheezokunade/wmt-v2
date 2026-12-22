import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { AuthContext, useAuth, type AuthState } from '../../auth/context';
import { freshAccessToken, type AuthUser } from '../../auth/session';
import type { MemberStore, Sender } from '../types';
import { OfflineContext, useNoConnection } from './context';
import type { OpenOffline } from './kit';
import { openPass } from './pass';

/** Connected, but Today hasn't come after this long: the copy is shown meanwhile. The same wait as "Reconnecting" (SESS-01). */
export const SLOW_OPEN_MS = 4000;
/** Opened from the copy and connected: how often the sign-in is tried again. */
const TRY_AGAIN_MS = 15_000;
/** Some phones' storage never answers. After this it's "Reconnecting", as it always was. */
export const STORE_WAIT_MS = 3000;

type KeepSending = (memberId: string, client: QueryClient) => () => void;

/** Knows Today's data, so it isn't in the app's first download. */
const copies = () => import('./copy');
const mayOpen = (userId: string) => () => openPass()?.id === userId;

/**
 * OFFLINE-2: goes around the app, inside AuthProvider. Where that says "reconnecting", a member whose sign-in may open
 * offline (pass.ts) and whose copy is on the phone gets Today instead. For the rest of the app she is signed in; every
 * read waits for the connection, and every tap is stored on the phone first. It also keeps the copy up to date, and
 * takes it away when the sign-in ends.
 *
 * `keepSending`: the app's one loop that sends what waits (OFFLINE-1), which AuthProvider starts only for a sign-in the
 * server has accepted. Without it (previews and tests) the sender's own is used.
 */
export function OfflineOpen({ open, keepSending, children }: { open: OpenOffline; keepSending?: KeepSending; children: ReactNode }) {
  const auth = useAuth();
  const client = useQueryClient();
  const offline = useNoConnection();
  /** undefined: not tried yet. null: this phone can't open offline now. */
  const [opened, setOpened] = useState<AuthUser | null | undefined>(undefined);

  // With no connection there's nothing to wait for: the client would go on trying for up to 30 seconds. Once it's open,
  // a connection that comes back mustn't close it again while the sign-in is still being checked.
  const stuck = auth.status === 'reconnecting' || (auth.status === 'loading' && (offline || Boolean(opened)));
  const signedIn = auth.status === 'signed-in' ? auth.user.id : null;
  const candidate = useMemo(() => (stuck ? (opened ?? openPass()) : null), [stuck, opened]);
  const memberId = signedIn ?? candidate?.id ?? null;
  const held = useMemberStore(open, memberId, keepSending);
  const store = held?.store ?? null;

  useEffect(() => {
    if (!stuck || opened !== undefined) return undefined;
    if (!candidate) { setOpened(null); return undefined; }
    let here = true;
    const settle = (user: AuthUser | null) => { if (here) setOpened(user); };
    const enough = window.setTimeout(() => settle(null), STORE_WAIT_MS);
    if (store) void copies().then(({ showCopies }) => showCopies(store, client, () => here && mayOpen(candidate.id)())).then((shown) => settle(shown ? candidate : null), () => settle(null));
    return () => { here = false; window.clearTimeout(enough); };
  }, [stuck, opened, candidate, store, client]);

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
    void import('./leave').then((m) => m.tidyPhone(open)).catch(() => undefined); // Not in the first download, and not urgent.
  }, [auth.status, signedIn, client, open]);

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
  const fromCopy = !signedIn && Boolean(opened);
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
  }, [fromCopy, client]);

  useKeepCopies(signedIn ? store : null);

  const state = useMemo<AuthState>(() => {
    if (!stuck) return auth;
    if (opened) return { status: 'signed-in', user: opened };
    return opened === undefined ? { status: 'loading', user: null } : auth;
  }, [auth, opened, stuck]);
  const now = useMemo(() => ({ store, sender: held?.sender ?? null, openedHere: fromCopy }), [store, held, fromCopy]);
  return (
    <OfflineContext.Provider value={now}>
      <AuthContext.Provider value={state}>{children}</AuthContext.Provider>
    </OfflineContext.Provider>
  );
}

/** The member's store and its sender, open for as long as she is the member here. */
function useMemberStore(open: OpenOffline, memberId: string | null, keepSending?: KeepSending): { store: MemberStore; sender: Sender } | null {
  const [held, setHeld] = useState<{ store: MemberStore; sender: Sender } | null>(null);
  const client = useQueryClient();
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
  }, [open, memberId, keepSending, client]);
  return held?.store.memberId === memberId ? held : null;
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
