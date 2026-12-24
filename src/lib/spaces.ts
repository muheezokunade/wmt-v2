import { peopleOrNone } from './people';
import { useQuery } from '@tanstack/react-query';
import { APP_HOST, SPACE_DOMAIN, spaceSlugFromHost } from './spaceHost';
import { addressSlug, lastSpaceId, rememberSpace } from './lastSpace';
import { clearFriendCode, readFriendCode } from './friendCode';
import { supabase } from './supabase';

export type SpaceRole = 'owner' | 'admin' | 'mentor' | 'moderator' | 'member';
export type SpaceStatus = 'active' | 'suspended' | 'archived';
/** status: paused by WMT (suspended) or closed for good (archived), MT-05. Left out: active. */
export type MySpace = { id: string; slug: string; name: string; role: SpaceRole; status?: SpaceStatus };

/** Why joining by invite link failed. The words come from public.join_space (F-06 migration). */
export type JoinFailure =
  | 'invite_not_found'
  | 'invite_expired'
  | 'invite_used_up'
  | 'space_closed'
  /** MT-04: the Space's plan has no place left, or has ended. */
  | 'space_full'
  | 'space_plan_ended'
  | 'removed'
  /** DEACTIVATE: an admin brings them back, not a link. */
  | 'deactivated'
  /** The request never reached the server. */
  | 'network'
  /** The server answered with an error we have no words for. */
  | 'unknown';

export class JoinError extends Error {
  readonly reason: JoinFailure;
  constructor(reason: JoinFailure) {
    super(reason);
    this.reason = reason;
    this.name = 'JoinError';
  }
}

const JOIN_FAILURES: JoinFailure[] = ['invite_not_found', 'invite_expired', 'invite_used_up', 'space_closed', 'space_full', 'space_plan_ended', 'removed', 'deactivated'];

/**
 * supabase-js reports a request that never reached the server with status 0 and the browser's
 * fetch message (Chrome "Failed to fetch", Safari "Load failed", Firefox "NetworkError…").
 */
export function isNetworkFailure(status: number, message: string): boolean {
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  return offline || status === 0 || /failed to fetch|load failed|networkerror|fetch failed/i.test(message);
}

export const mySpacesKey = (userId: string) => ['my-spaces', userId] as const;

/** The Spaces the signed-in member is active in (RLS shows only their own Spaces). */
export async function fetchMySpaces(userId: string): Promise<MySpace[]> {
  const { data, error } = await supabase()
    .from('memberships')
    .select('role, space:spaces!inner(id, slug, name, status)')
    .eq('user_id', userId)
    .eq('status', 'active')
    .order('created_at');
  if (error) throw error;
  type Row = { role: SpaceRole; space: { id: string; slug: string; name: string; status: SpaceStatus } };
  return ((data ?? []) as unknown as Row[]).map((row) => ({ ...row.space, role: row.role }));
}

/** The first name of whoever runs a Space ("Aisha", "Aisha or Yusuf"), for a member looking at its paused page. */
export function useWhoRuns(spaceId: string, wanted: boolean) {
  return useQuery({
    queryKey: ['who-runs', spaceId], enabled: wanted,
    queryFn: async (): Promise<string | null> => {
      const { data, error } = await supabase().from('memberships').select('user_id').eq('space_id', spaceId)
        .eq('role', 'owner').eq('status', 'active').order('created_at').limit(2);
      if (error) throw error;
      const ids = (data ?? []).map((m) => m.user_id as string);
      if (!ids.length) return null;
      const people = await peopleOrNone(ids);
      const names = ids.map((id) => people.get(id)?.first_name).filter(Boolean);
      return names.join(' or ') || null;
    },
  });
}

export function useMySpaces(userId: string | null) {
  return useQuery({
    queryKey: mySpacesKey(userId ?? 'none'),
    queryFn: () => fetchMySpaces(userId as string),
    enabled: Boolean(userId),
  });
}

/** What the sign-in screen can say about an invite link before anyone signs in (M-68). */
export type InviteStatus = { status: 'ok'; name: string } | { status: JoinFailure };

/** Whether an invite link works. Null when it can't be told (offline): then signing in goes on as usual. */
export async function inviteStatus(code: string): Promise<InviteStatus | null> {
  const { data, error } = await supabase().rpc('invite_status', { p_code: code });
  const answer = data as { status?: string; name?: string } | null;
  if (error || !answer) return null;
  if (answer.status === 'ok' && answer.name) return { status: 'ok', name: answer.name };
  const failure = JOIN_FAILURES.find((r) => r === answer.status);
  return failure ? { status: failure } : null;
}

/** Joins the Space an invite link belongs to and returns its id. Safe to call twice. */
export async function joinSpace(code: string): Promise<string> {
  // INVITE-1: the friend's code she arrived with, if any; the database records it only at a first join.
  const friend = readFriendCode();
  const { data, error, status } = await supabase().rpc('join_space', friend ? { p_code: code, p_friend: friend } : { p_code: code });
  if (error) {
    const known = JOIN_FAILURES.find((r) => error.message.includes(r));
    throw new JoinError(known ?? (isNetworkFailure(status, error.message) ? 'network' : 'unknown'));
  }
  if (friend) clearFriendCode();
  return data as string;
}

export { addressSlug, lastSpaceId, rememberSpace };

/**
 * Where to open another Space. On a Space's own address that Space's address (the app's own if that name has no
 * address), since this address always opens its own Space; anywhere else the path, after rememberSpace.
 */
export function otherSpaceUrl(other: Pick<MySpace, 'slug'>, path = '/today', onAddress = addressSlug() !== null): string {
  if (!onAddress) return path;
  const host = `${other.slug}.${SPACE_DOMAIN}`;
  return `https://${spaceSlugFromHost(host) ? host : APP_HOST}${path}`;
}

/**
 * On a Space's own address: that Space, or none if the member isn't in it (never another one under its name).
 * Anywhere else: the Space they used last.
 */
export function spaceForAddress(spaces: MySpace[], slug: string | null, preferredId: string | null): MySpace | null {
  return slug ? (spaces.find((space) => space.slug === slug) ?? null) : pickSpace(spaces, preferredId);
}

export function pickSpace(spaces: MySpace[], preferredId: string | null): MySpace | null {
  return spaces.find((space) => space.id === preferredId) ?? spaces[0] ?? null;
}
