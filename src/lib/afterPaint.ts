import { useEffect, useState } from 'react';

/**
 * TODAY-FAST: false until what's on screen has been painted and the phone has a quiet moment (or a second has gone by).
 * For reads a screen can do without at first, so they don't slow down what the member came for.
 */
export function useAfterPaint(ready: boolean): boolean {
  const [after, setAfter] = useState(false);
  useEffect(() => {
    if (!ready || after) return undefined;
    // Safari has no requestIdleCallback.
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(() => setAfter(true), { timeout: 1000 });
      return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(() => setAfter(true), 200);
    return () => window.clearTimeout(id);
  }, [ready, after]);
  return after;
}
