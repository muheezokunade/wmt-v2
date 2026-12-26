/**
 * QURAN-WALK 1 (Reviewer, #830 25 Dec 21:56): offline, TanStack Query pauses a page's read instead of failing it, so
 * the page waited on "Loading page…" for good. A page not saved yet says why it waits; it opens by itself once she's
 * back online.
 */
export const OFFLINE_PAGE = 'You’re offline. This page opens when you’re back online.';

/** True while a page's read waits for a connection (it has nothing saved to show). */
export const waitsOffline = (read: { isPending: boolean; fetchStatus: string }) => read.isPending && read.fetchStatus === 'paused';
