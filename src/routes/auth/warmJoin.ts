import { nextInvite } from '../../app/next';
import { readJoinIntent } from '../../lib/joinDirect';

/**
 * FIRST-MINUTES (#27, 23 Dec): someone who saved a place and is signing in goes through these screens next. Fetched while
 * she finds her code, so she doesn't wait for each one after it. Anyone else fetches nothing here.
 */
export function warmJoin(): void {
  if (!readJoinIntent() || nextInvite()) return;
  for (const load of [() => import('../../app/AppGate'), () => import('./NoSpace'), () => import('../welcome/Welcome')]) {
    void load().catch(() => undefined); // The screen itself asks again, and says so if it can't be had.
  }
}
