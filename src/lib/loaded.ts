import { useEffect, useState } from 'react';

/** What a screen needs to know of a read (a TanStack query fits). */
export type Read = { data?: unknown; isError?: boolean; fetchStatus?: string; refetch: () => unknown };

/**
 * UX-TRUTH: a read that failed, or can't start for lack of a connection, with nothing saved from before. A screen shows
 * <LoadError> for it, never "0" or "Nothing here": we don't know that.
 */
export const notLoaded = (read: Read): boolean => read.data === undefined && (Boolean(read.isError) || read.fetchStatus === 'paused');

/**
 * For a screen that waits so nothing moves under a finger: true once it's `answered`, or after `atMost` ms, and true from then
 * on. Without that, trying again counts as waiting, and what was already on the screen goes away (Claude 9, #830, 24 Dec).
 */
export function useOnceReady(answered: boolean, atMost?: number): boolean {
  const [ready, setReady] = useState(answered);
  if (answered && !ready) setReady(true);
  useEffect(() => {
    if (ready || !atMost) return undefined;
    const timer = window.setTimeout(() => setReady(true), atMost);
    return () => window.clearTimeout(timer);
  }, [ready, atMost]);
  return ready || answered;
}
