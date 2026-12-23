import { useEffect, useMemo, useState, type ComponentType, type ReactNode } from 'react';
import type { QueryClient } from '@tanstack/react-query';
import { AuthContext, useAuth, type AuthState } from '../../auth/context';
import type { AuthUser } from '../../auth/session';
import type { MemberStore, Sender } from '../types';
import { OfflineContext, useNoConnection } from './context';
import type { OpenOffline } from './kit';
import type { OfflineWork } from './OfflineWork';
import { openPass } from './pass';

/** Some phones' storage never answers. After this it's "Reconnecting", as it always was. */
export const STORE_WAIT_MS = 3000;

export type KeepSending = (memberId: string, client: QueryClient) => () => void;
export type Held = { store: MemberStore; sender: Sender };

/**
 * OFFLINE-2: goes around the app, inside AuthProvider. Where that says "reconnecting", a member whose sign-in may open
 * offline (pass.ts) and whose copy is on the phone gets Today instead. For the rest of the app she is signed in; every
 * read waits for the connection, and every tap is stored on the phone first. It also keeps the copy up to date, and
 * takes it away when the sign-in ends.
 *
 * `keepSending`: the app's one loop that sends what waits (OFFLINE-1), which AuthProvider starts only for a sign-in the
 * server has accepted. Without it (previews and tests) the sender's own is used.
 *
 * Only what the first screen needs is here. The rest (OfflineWork) is fetched beside it, so Today is as light as it was.
 */
export function OfflineOpen({ open, keepSending, children }: { open: OpenOffline; keepSending?: KeepSending; children: ReactNode }) {
  const auth = useAuth();
  const offline = useNoConnection();
  /** undefined: not tried yet. null: this phone can't open offline now. */
  const [opened, setOpened] = useState<AuthUser | null | undefined>(undefined);
  const [has, setHeld] = useState<Held | null>(null);
  const [Work, setWork] = useState<ComponentType<Parameters<typeof OfflineWork>[0]> | null>(null);
  // Not lazy(): if it can't be fetched, the app must go on as it does without it.
  useEffect(() => { void import('./OfflineWork').then((m) => setWork(() => m.OfflineWork), () => undefined); }, []);

  // With no connection there's nothing to wait for: the client would go on trying for up to 30 seconds. Once it's open,
  // a connection that comes back mustn't close it again while the sign-in is still being checked.
  const stuck = auth.status === 'reconnecting' || (auth.status === 'loading' && (offline || Boolean(opened)));
  const signedIn = auth.status === 'signed-in' ? auth.user.id : null;
  const candidate = useMemo(() => (stuck ? (opened ?? openPass()) : null), [stuck, opened]);
  const memberId = signedIn ?? candidate?.id ?? null;
  const held = has?.store.memberId === memberId ? has : null;

  useEffect(() => {
    if (!stuck || opened !== undefined) return undefined;
    if (!candidate) { setOpened(null); return undefined; }
    const enough = window.setTimeout(setOpened, STORE_WAIT_MS, null);
    return () => window.clearTimeout(enough);
  }, [stuck, opened, candidate]);

  const state = useMemo<AuthState>(() => {
    if (!stuck) return auth;
    if (opened) return { status: 'signed-in', user: opened };
    return opened === undefined ? { status: 'loading', user: null } : auth;
  }, [auth, opened, stuck]);
  const fromCopy = !signedIn && Boolean(opened);
  const now = useMemo(() => ({ store: held?.store ?? null, sender: held?.sender ?? null, openedHere: fromCopy, open }), [held, fromCopy, open]);
  return (
    <OfflineContext.Provider value={now}>
      {Work && <Work {...{ open, keepSending, auth, offline, candidate, opened, setOpened, memberId, held, setHeld }} />}
      <AuthContext.Provider value={state}>{children}</AuthContext.Provider>
    </OfflineContext.Provider>
  );
}
