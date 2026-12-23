import { useSyncExternalStore } from 'react';

const WIDE = '(min-width: 82em)';
const query = () => (typeof window.matchMedia === 'function' ? window.matchMedia(WIDE) : null);
function subscribe(callback: () => void) {
  const media = query();
  media?.addEventListener('change', callback);
  return () => media?.removeEventListener('change', callback);
}

/** Room for two columns beside the laptop's menu: the same width as data-laptop in AppShell.module.css. */
export const useWide = () => useSyncExternalStore(subscribe, () => query()?.matches ?? false, () => false);
