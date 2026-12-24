import { useLayoutEffect, useRef, type ReactNode } from 'react';

const STILL_MS = 800;

/**
 * Around cards that go when they're answered (#830, 24 Dec). The next one's button comes up in the same place, so the second
 * tap of a double tap, or an impatient one on a slow line, answered for the next person too. For 0.8 seconds after what's
 * here changes (`of`), a tap does nothing.
 */
export function StillTaps({ of, children }: { of: string; children: ReactNode }) {
  const before = useRef(of);
  const changed = useRef(-Infinity);
  useLayoutEffect(() => {
    if (before.current === of) return;
    before.current = of;
    changed.current = performance.now();
  }, [of]);
  return (
    <div style={{ display: 'contents' }} onClickCapture={(e) => {
      if (performance.now() - changed.current >= STILL_MS) return;
      e.preventDefault();
      e.stopPropagation();
    }}>
      {children}
    </div>
  );
}
