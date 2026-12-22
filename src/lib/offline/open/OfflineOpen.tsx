import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AuthContext, useAuth, type AuthState } from '../../auth/context';
import { freshAccessToken, type AuthUser } from '../../auth/session';
import { mySpacesKey, type MySpace } from '../../spaces';
import { myDayKey } from '../../today';
import { profileKey, type Profile } from '../../you';
import type { MemberStore, Sender } from '../types';
import { OfflineContext, useNoConnection } from './context';
import { dropCopies, saveCopies, showCopies } from './copy';
import type { OfflineKit } from './kit';
import { noteMemberHere, tidyPhone } from './leave';
import { isSharedDevice, openPass } from './pass';

/** Connected, but Today hasn't come after this long: the copy is shown meanwhile. The same wait as "Reconnecting" (SESS-01). */
export const SLOW_OPEN_MS = 4000;
/** A copy is saved this long after the last change, so a burst of answers makes one. */
const SETTLE_MS = 800;
/** Opened from the copy and connected: how often the sign-in is tried again. */
const TRY_AGAIN_MS = 15_000;
/** Some phones' storage never answers. After this it's "Reconnecting", as it always was. */
export const STORE_WAIT_MS = 3000;

const mayOpen = (userId: string) => () => openPass()?.id === userId;

/**
 * OFFLINE-2: goes around the app, inside AuthProvider. Where that says "reconnecting", a member whose sign-in may open
 * offline (pass.ts) and whose copy is on the phone gets Today instead. For the rest of the app she is signed in; every
 * read waits for the connection, and every tap is stored on the phone first. It also keeps the copy up to date, and
 * takes it away when the sign-in ends.
 */
export function OfflineOpen({ kit, children }: { kit: OfflineKit; children: ReactNode }) {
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
  const held = useMemberStore(kit, memberId);
  const store = held?.store ?? null;

  useEffect(() => {
    if (!stuck || opened !== undefined) return undefined;
    if (!candidate) { setOpened(null); return undefined; }
    let here = true;
    const settle = (user: AuthUser | null) => { if (here) setOpened(user); };
    const enough = window.setTimeout(() => settle(null), STORE_WAIT_MS);
    if (store) void showCopies(store, client, () => here && mayOpen(candidate.id)()).then((shown) => settle(shown ? candidate : null), () => settle(null));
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
    void tidyPhone(kit.openStore);
  }, [auth.status, signedIn, client, kit]);

  // Signed in, but the first read is slow or can't get out: show the copy meanwhile. The same pass is needed.
  useEffect(() => {
    if (!signedIn || !store) return undefined;
    const timer = window.setTimeout(() => {
      if (client.getQueryData(mySpacesKey(signedIn)) === undefined) void showCopies(store, client, mayOpen(signedIn)).catch(() => undefined);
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
function useMemberStore({ openStore, senderFor }: OfflineKit, memberId: string | null): { store: MemberStore; sender: Sender } | null {
  const [held, setHeld] = useState<{ store: MemberStore; sender: Sender } | null>(null);
  useEffect(() => {
    if (!memberId) return undefined;
    let here = true;
    let stop = () => {};
    void openStore(memberId).then((store) => {
      if (!here) { store.close(); return; }
      const sender = senderFor(store);
      const stopSending = sender.start();
      const stopHearing = store.subscribe((event) => { if (event.type === 'cleared') setHeld(null); });
      stop = () => { stopSending(); stopHearing(); store.close(); };
      setHeld({ store, sender });
    }).catch(() => undefined);
    return () => { here = false; stop(); setHeld(null); };
  }, [openStore, senderFor, memberId]);
  return held?.store.memberId === memberId ? held : null;
}

/** Keeps the copies up to date with what the server sends. On a device marked as shared none is kept, and what was is dropped. */
function useKeepCopies(store: MemberStore | null) {
  const client = useQueryClient();
  useEffect(() => {
    if (!store) return undefined;
    const userId = store.memberId;
    /** When each read was sent. One from before this page's scripts ran (TODAY-FAST) counts from the page's own start. */
    const asked = new Map<string, number>();
    const pageStart = Math.floor(performance.timeOrigin);
    let timer: number | undefined;
    const keep = async () => {
      timer = undefined;
      const profile = client.getQueryData<Profile>(profileKey(userId));
      const spaces = client.getQueryData<MySpace[]>(mySpacesKey(userId));
      // Nor for a member who has asked to delete her account, or is in no group any more.
      if (isSharedDevice() || profile?.deletion_requested_at || spaces?.length === 0) { await dropCopies(store); return; }
      // First, so there's never a copy that the end of her sign-in wouldn't find.
      noteMemberHere(userId);
      const day = client.getQueryCache().findAll({ queryKey: myDayKey('', '').slice(0, 1) }).map((q) => asked.get(q.queryHash) ?? pageStart);
      await saveCopies(store, client, day.length ? Math.min(...day) : pageStart);
    };
    const soon = () => { timer ??= window.setTimeout(() => void keep().catch(() => undefined), SETTLE_MS); };
    const stop = client.getQueryCache().subscribe((event) => {
      if (event.type !== 'updated') return;
      if (event.action.type === 'fetch') asked.set(event.query.queryHash, Date.now());
      if (event.action.type === 'success') soon();
    });
    soon();
    return () => { stop(); window.clearTimeout(timer); };
  }, [client, store]);
}
