import { useLayoutEffect, type RefObject } from 'react';
import { useLaptop } from '../../app/useLaptop';

/**
 * Keeps a row that sticks above the tab bar exactly on top of it: the bar is taller at large text sizes. Only the bar at
 * the bottom counts (data-tab-bar). On a laptop the tabs are a menu on the left, so there's nothing to stand on, and the
 * row's own styles put it at the bottom of the screen.
 */
export function useAboveTabBar(row: RefObject<HTMLElement | null>) {
  const laptop = useLaptop();
  useLayoutEffect(() => {
    const el = row.current;
    const bar = document.querySelector('[data-tab-bar]');
    if (!bar || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => (row.current ?? el)?.style.setProperty('--tab-bar', `${bar.getBoundingClientRect().height}px`));
    observer.observe(bar);
    return () => {
      observer.disconnect();
      (row.current ?? el)?.style.removeProperty('--tab-bar');
    };
  }, [row, laptop]);
}
