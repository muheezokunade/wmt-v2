import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

/**
 * UI-MOTION (Reviewer, 18 Dec; Muheez's video, 17 Dec): small animations, behind a build switch that
 * is off until Muheez turns it on after the beta. Previews build with it on; production only when the
 * repository variable MOTION_ON is true (deploy.yml).
 *
 * The phone's reduce-motion setting always wins: with it on, nothing moves and every control acts as
 * it did before (a destructive button is a plain tap again).
 */
export const motionEnabled = import.meta.env.VITE_MOTION === 'true';

const REDUCE = '(prefers-reduced-motion: reduce)';

function subscribe(onChange: () => void) {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {};
  const query = window.matchMedia(REDUCE);
  query.addEventListener?.('change', onChange);
  return () => query.removeEventListener?.('change', onChange);
}
const reduced = () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(REDUCE).matches : false);

/** True when the switch is on and the phone hasn't asked for reduced motion. */
export function useMotion(): boolean {
  const reduce = useSyncExternalStore(subscribe, reduced, () => false);
  return motionEnabled && !reduce;
}

/** Marks <html data-motion> so the stylesheets can scope every animation to the switch. */
export function markMotion(): void {
  if (motionEnabled && typeof document !== 'undefined') document.documentElement.dataset.motion = 'on';
}

/** Hold to confirm: how long the fill takes (about 600 ms, the one animation allowed past 300 ms). */
export const HOLD_MS = 600;
/** A progress button shows its tick for this long after the action finishes, then its label again. */
export const TICK_MS = 1200;

/** For a progress button: `flash()` after the action succeeds shows the tick for TICK_MS. */
export function useTick(): { done: boolean; flash: () => void } {
  const [done, setDone] = useState(false);
  const timer = useRef<number | null>(null);
  useEffect(() => () => { if (timer.current !== null) window.clearTimeout(timer.current); }, []);
  return {
    done,
    flash: () => {
      setDone(true);
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setDone(false), TICK_MS);
    },
  };
}
