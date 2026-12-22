import type { MemberStore, Sender } from './types';

/** OFFLINE-1: off unless the build says "true". Off, nothing here is loaded and the app is as it was. */
export const offlineOn = import.meta.env.VITE_OFFLINE === 'true';

const senders = new WeakMap<MemberStore, Sender>();

/** The member's store and its sender, the same two for every screen. Loaded only when asked for, so it adds nothing to what Today loads first. */
export async function openOffline(memberId: string): Promise<{ store: MemberStore; sender: Sender }> {
  const [{ openQueueStore }, { createSender }, { toServer }] = await Promise.all([import('./store'), import('./sender'), import('./transport')]);
  const store = await openQueueStore(memberId);
  const sender = senders.get(store) ?? createSender(store, toServer);
  senders.set(store, sender);
  return { store, sender };
}
