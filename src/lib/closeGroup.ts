import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';

/** SPACES-EXIT: an owner closes their group, and opens it again. Nothing is deleted. */
export async function closeGroup(spaceId: string): Promise<void> {
  const { error } = await supabase().rpc('close_space', { p_space: spaceId });
  if (error) throw error;
}
export async function reopenGroup(spaceId: string): Promise<void> {
  const { error } = await supabase().rpc('reopen_space', { p_space: spaceId });
  if (error) throw error;
}

export const closedByOwnerKey = (spaceId: string) => ['closed-by-owner', spaceId] as const;
/** Whether a group that isn't open was closed by its owner, rather than paused by WMT. */
export function useClosedByOwner(spaceId: string, wanted: boolean) {
  return useQuery({
    queryKey: closedByOwnerKey(spaceId), enabled: wanted,
    queryFn: async (): Promise<boolean> => {
      const { data, error } = await supabase().rpc('closed_by_owner', { p_space: spaceId });
      if (error) throw error;
      return data === true;
    },
  });
}

export function closeMessage(error: unknown): string {
  const text = typeof error === 'object' && error && 'message' in error ? String((error as { message: unknown }).message) : '';
  if (text.includes('payout_in_progress')) return 'A payout to you is on its way. Once it’s arrived, you can close your group.';
  if (text.includes('not_open')) return 'Your group is already closed. Reload the page to see it.';
  return 'That didn’t go through, so your group is still open. Check your connection and try again.';
}
export function reopenMessage(error: unknown): string {
  const text = typeof error === 'object' && error && 'message' in error ? String((error as { message: unknown }).message) : '';
  if (text.includes('paused_by_wmt')) return 'WMT has paused your group, so only WMT can open it. Message us and we’ll reply.';
  if (text.includes('not_closed')) return 'Your group is already open. Reload the page to see it.';
  return 'That didn’t go through, so your group is still closed. Check your connection and try again.';
}
