import { useLayoutEffect, type RefObject } from 'react';

/** Keeps a row that sticks above the tab bar exactly on top of it: the bar is taller at large text sizes. */
export function useAboveTabBar(row: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const bar = document.querySelector('nav[aria-label="Main"]');
    if (!bar || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => row.current?.style.setProperty('--tab-bar', `${bar.getBoundingClientRect().height}px`));
    observer.observe(bar);
    return () => observer.disconnect();
  }, [row]);
}
