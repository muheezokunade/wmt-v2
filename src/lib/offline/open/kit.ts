import type { MemberStore, OpenStore, Sender } from '../types';

/** What the screens need from OFFLINE-1: a way to open a member's store, and a sender for it. */
export type OfflineKit = { openStore: OpenStore; senderFor: (store: MemberStore) => Sender };
