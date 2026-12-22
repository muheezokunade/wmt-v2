import type { QueryClient } from '@tanstack/react-query';
import type { MemberStore, Sender } from './types';

/** OFFLINE-1: off unless the build says "true". Off, the app is as it was, and the build leaves out all that is loaded below. */
export const offlineOn = import.meta.env.VITE_OFFLINE === 'true';

const senders = new WeakMap<MemberStore, Sender>();

// Each import stands behind the switch in this file: only then does the build see that it's never reached.
const off = () => Promise.reject(new Error('VITE_OFFLINE is off'));
const load = import.meta.env.VITE_OFFLINE === 'true'
  ? { parts: () => Promise.all([import('./store'), import('./sender'), import('./transport')]), run: () => import('./run'), closeDay: () => import('./closeDay') }
  : { parts: off, run: off, closeDay: off };

/** The member's store and its sender, the same two for every screen. Loaded only when asked for, so it adds nothing to what Today loads first. */
export async function openOffline(memberId: string): Promise<{ store: MemberStore; sender: Sender }> {
  const [{ openQueueStore }, { createSender }, { toServer }] = await load.parts();
  const store = await openQueueStore(memberId);
  const sender = senders.get(store) ?? createSender(store, toServer);
  senders.set(store, sender);
  return { store, sender };
}

/** While this member uses the app: sends what waits, and keeps the screens' data up to date with it (run.ts). */
export function keepSending(memberId: string, client: QueryClient): () => void {
  let ended = false;
  let stop: (() => void) | undefined;
  void load.run().then(({ run }) => { if (!ended) stop = run(memberId, client); }).catch(() => undefined);
  return () => {
    ended = true;
    stop?.();
  };
}

export const loadCloseDay = () => load.closeDay();
