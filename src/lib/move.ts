import { supabase } from './supabase';

/** MG-04: where a member's "Move me to the new app" stands. */
export type MoveStatus = 'none' | 'queued' | 'moving' | 'moved' | 'kept_on_old_app' | 'no_old_account';

export interface MoveState {
  status: MoveStatus;
  /** When her old account became read-only (moved members only). */
  readOnlyAt: string | null;
}

export const moveKey = (spaceId: string, userId: string) => ['move-me', spaceId, userId] as const;
export const moveOpenKey = (spaceId: string) => ['move-me-open', spaceId] as const;

/** The button is behind the move_me flag (F-13), off until Muheez starts the moves. */
export async function moveMeOpen(spaceId: string): Promise<boolean> {
  const { data, error } = await supabase().rpc('feature_enabled', { p_key: 'move_me', p_space: spaceId });
  if (error) throw error;
  return data === true;
}

/** Her latest request and the read-only flag (both readable by her alone). */
export async function moveState(spaceId: string, userId: string): Promise<MoveState> {
  const db = supabase();
  const [flag, req] = await Promise.all([
    db.from('old_app_accounts').select('read_only_at').eq('user_id', userId).maybeSingle(),
    db.from('move_requests').select('status').eq('space_id', spaceId).eq('user_id', userId)
      .order('requested_at', { ascending: false }).limit(1).maybeSingle(),
  ]);
  if (flag.error) throw flag.error;
  if (req.error) throw req.error;
  if (flag.data) return { status: 'moved', readOnlyAt: flag.data.read_only_at as string };
  return { status: ((req.data?.status as MoveStatus | undefined) ?? 'none'), readOnlyAt: null };
}

/** The tap. Asking again returns the same request. */
export async function requestMove(spaceId: string): Promise<MoveStatus> {
  const { data, error } = await supabase().rpc('request_move', { p_space: spaceId });
  if (error) throw error;
  return ((data as { status?: MoveStatus } | null)?.status ?? 'queued');
}
