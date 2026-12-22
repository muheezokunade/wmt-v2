import type { MemberStore, Sender } from '../types';

/**
 * How the screens reach the store: openOffline (src/lib/offline), or the stand-in for previews and tests. Asked twice
 * for a member it gives the same store, shared by every screen, so nobody here closes it.
 */
export type OpenOffline = (memberId: string) => Promise<{ store: MemberStore; sender: Sender }>;
