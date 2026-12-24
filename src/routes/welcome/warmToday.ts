import type { QueryClient } from '@tanstack/react-query';
import { supabase } from '../../lib/supabase';
import { myTomorrowRead } from '../../lib/today';
import { fillFromStart, type TodayStart } from '../../lib/todayStart';

/**
 * FIRST-MINUTES (#27, 23 Dec): the same one read, asked for while a newcomer reads the last page of the welcome, so Today
 * is there when she finishes. `wanted` is false once she has moved on: an answer that comes late changes nothing then.
 * If it fails, Today asks for everything itself, as it always has.
 */
export async function warmToday(client: QueryClient, spaceId: string, userId: string, wanted: () => boolean): Promise<void> {
  void client.prefetchQuery({ ...myTomorrowRead(spaceId, userId), retry: false });
  const { data } = await supabase().rpc('today_start', { p_space: spaceId, p_slug: null });
  const start = data as TodayStart | null;
  // Where she is in the welcome is the welcome's own to say.
  if (wanted() && start?.space_id === spaceId) fillFromStart(client, { userId, start: { ...start, onboarding: undefined }, at: Date.now() });
}
