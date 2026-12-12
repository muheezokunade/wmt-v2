import { useSyncExternalStore } from 'react';

const wide = '(min-width: 820px) and (orientation: landscape), (min-width: 1024px) and (hover: hover) and (pointer: fine)';

function facingViewport() {
  return typeof window.matchMedia === 'function' && window.matchMedia(wide).matches;
}

function subscribe(callback: () => void) {
  if (typeof window.matchMedia !== 'function') return () => undefined;
  const query = window.matchMedia(wide);
  query.addEventListener('change', callback);
  return () => query.removeEventListener('change', callback);
}

export function useFacingPages() {
  return useSyncExternalStore(subscribe, facingViewport, () => false);
}

/** The other page of a spread, and whether it comes before the current one. */
export type FacingPage = { page: number; before: boolean };

/**
 * A printed Mushaf spread is the odd page on the right and the even page on the left (1|2, 3|4…).
 * An odd page pairs with the next one (when the day's pages allow it); an even page pairs with the
 * one before it, which is shown but not counted again (#27, 12 Dec: opening on page 2 showed 2|3).
 */
export function facingPage(page: number, canAdvance: boolean, wide: boolean): FacingPage | null {
  if (!wide) return null;
  if (page % 2 === 0) return page > 1 ? { page: page - 1, before: true } : null;
  return canAdvance && page < 604 ? { page: page + 1, before: false } : null;
}
