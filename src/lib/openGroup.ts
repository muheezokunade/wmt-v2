import { otherSpaceUrl, rememberSpace, type MySpace } from './spaces';

/** Opens another of their groups, on Today. */
export function openGroup(group: MySpace) {
  rememberSpace(group.id);
  // The router keeps how far down this page was, and would open Today there: this runs after it has saved.
  window.addEventListener('pagehide', () => sessionStorage.removeItem('react-router-scroll-positions'), { once: true });
  window.location.assign(otherSpaceUrl(group));
}
