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

export function facingPage(page: number, canAdvance: boolean, wide: boolean) {
  return wide && canAdvance && page < 604 ? page + 1 : null;
}
