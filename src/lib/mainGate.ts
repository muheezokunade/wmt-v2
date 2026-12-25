import { readFriendCode } from './friendCode';
import { APP_ORIGIN, MAIN_ORIGIN, endOldApp, fromOldIcon, whereItOpens } from './mainAddress';
import { markMovedHere } from './movedHere';

/**
 * MAIN-ADDRESS: runs before anything else on wemovetomorrow.com, and only there (main.tsx). 'here' shows the page as usual, 'moved' is
 * for the old app's icon, and null means the browser is on its way to the app's address.
 */
export function mainGate(leave: (to: string) => void = (to) => window.location.assign(to)): 'here' | 'moved' | null {
  // Not an app: no worker (app/appUpdate.ts looks for this), and nothing to install.
  document.documentElement.dataset.mainAddress = '';
  document.querySelector('link[rel="manifest"]')?.remove();
  void endOldApp();
  if (fromOldIcon()) return 'moved';
  const to = whereItOpens(new URL(window.location.href), readFriendCode());
  if (to) {
    // MOVED-HERE: an old address opened here, so sign-in can say WMT has moved. Not for the pages' own links below.
    window.location.replace(to.startsWith(APP_ORIGIN + '/') ? markMovedHere(to) : to);
    return null;
  }
  // The pages' own links are to paths. One that opens elsewhere goes there straight away, before the router takes it.
  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target instanceof Element ? event.target.closest('a') : null;
    if (!link || link.target === '_blank' || link.origin !== window.location.origin) return;
    const there = whereItOpens(new URL(link.href), readFriendCode());
    if (!there) return;
    event.preventDefault();
    event.stopPropagation();
    leave(there);
  }, true);
  const canonical = document.createElement('link');
  canonical.rel = 'canonical';
  canonical.href = MAIN_ORIGIN + (window.location.pathname.replace(/\/+$/, '') || '/');
  document.head.append(canonical);
  return 'here';
}
