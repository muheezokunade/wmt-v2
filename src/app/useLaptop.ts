import { useSyncExternalStore } from 'react';

const LAPTOP = '(min-width: 1024px)';
const query = () => (typeof window.matchMedia === 'function' ? window.matchMedia(LAPTOP) : null);
function subscribe(callback: () => void) {
  const media = query();
  media?.addEventListener('change', callback);
  return () => media?.removeEventListener('change', callback);
}

/** LEFT-MENU: the width from which the five tabs are a menu on the left, the same as the admin pages' own menu. */
export const useLaptop = () => useSyncExternalStore(subscribe, () => query()?.matches ?? false, () => false);
