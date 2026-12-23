import { useEffect, useRef } from 'react';
import { useLocation, useMatches } from 'react-router-dom';
import { titleFor } from './routeTitle';

/**
 * UI audit 6 Dec, finding 6: every screen names itself ("Today · WMT", "Qur'an · Grow · WMT"), so
 * screen readers, browser tabs, history and the iOS app switcher say where the member is. After a
 * move (not on the first load), focus goes to the new screen's heading, so a screen reader starts
 * reading the new screen instead of staying on the button that was tapped.
 */
export function RouteFocus() {
  const matches = useMatches();
  const { pathname } = useLocation();
  const title = titleFor(matches);
  const first = useRef(true);

  useEffect(() => {
    document.title = title ? `${title} · WMT` : 'WMT';
  }, [title]);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    // Lazy screens render their heading a moment later: wait for it (up to 3 s), then focus it.
    let frame = 0;
    const started = performance.now();
    const focusHeading = () => {
      // Back to a list that has already put focus on the row they opened (Missed days): leave it there.
      if (document.activeElement?.hasAttribute('data-back-here')) return;
      const heading = document.querySelector<HTMLElement>('main h1, h1');
      if (heading) {
        if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
        heading.focus({ preventScroll: true });
        return;
      }
      if (performance.now() - started < 3000) frame = requestAnimationFrame(focusHeading);
    };
    frame = requestAnimationFrame(focusHeading);
    return () => cancelAnimationFrame(frame);
  }, [pathname]);

  return null;
}
