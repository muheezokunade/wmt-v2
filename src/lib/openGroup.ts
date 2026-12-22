import { otherSpaceUrl, rememberSpace, type MySpace } from './spaces';

const LEFT = 'wmt.left_group';

/** Opens another of their groups, on Today. `left`: the group they've just left, named once where they land. */
export function openGroup(group: MySpace, left?: string) {
  rememberSpace(group.id);
  // Only a courtesy: a phone that won't keep it still opens the group.
  try { if (left) sessionStorage.setItem(LEFT, left); } catch { /* storage is off */ }
  // The router keeps how far down this page was, and would open Today there: this runs after it has saved.
  window.addEventListener('pagehide', () => sessionStorage.removeItem('react-router-scroll-positions'), { once: true });
  window.location.assign(otherSpaceUrl(group));
}

/** The group they left on the way here, or null. */
export function justLeft(): string | null {
  try { return sessionStorage.getItem(LEFT); } catch { return null; }
}
export function forgetLeft(): void {
  try { sessionStorage.removeItem(LEFT); } catch { /* storage is off */ }
}
