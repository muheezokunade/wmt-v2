import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { nextInvite } from '../../app/next';
import { useAuth } from '../../lib/auth';
import { inactiveSpacesRead } from '../../lib/deactivate';
import { readJoinIntent } from '../../lib/joinDirect';

/**
 * FIRST-MINUTES (#27, 23 Dec): someone who saved a place and is signing in goes through these screens next. Fetched while
 * she finds her code, so she doesn't wait for each one after it. Anyone else fetches nothing here.
 */
export function useWarmJoin(): void {
  const [joining] = useState(() => Boolean(readJoinIntent()) && !nextInvite());
  const client = useQueryClient();
  const userId = useAuth().user?.id;
  useEffect(() => {
    if (!joining) return;
    for (const load of [() => import('../../app/AppGate'), () => import('./NoSpace'), () => import('../welcome/Welcome')]) {
      void load().catch(() => undefined); // The screen itself asks again, and says so if it can't be had.
    }
  }, [joining]);
  // Signed in: the gate asks this once it knows she's in no group, and she most likely isn't. So ask alongside.
  useEffect(() => {
    if (joining && userId) void client.prefetchQuery(inactiveSpacesRead(userId));
  }, [joining, userId, client]);
}
