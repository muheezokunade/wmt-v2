import { useQuery } from '@tanstack/react-query';
import { APP_HOST, SPACE_DOMAIN, spaceSlugFromHost } from './spaceHost';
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

const JOIN_FAILURES: JoinFailure[] = ['invite_not_found', 'invite_expired', 'invite_used_up', 'space_closed', 'space_full', 'space_plan_ended', 'removed'];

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

export function useMySpaces(userId: string | null) {
  return useQuery({
    queryKey: mySpacesKey(userId ?? 'none'),
    queryFn: () => fetchMySpaces(userId as string),
    enabled: Boolean(userId),
  });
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

const LAST_SPACE_KEY = 'wmt.space';

/** The app opens the Space the member used last (01 Engineering Design 5.2). */
export function lastSpaceId(): string | null {
  try {
    return window.localStorage.getItem(LAST_SPACE_KEY);
  } catch {
    return null;
  }
}

export function rememberSpace(spaceId: string): void {
  try {
    window.localStorage.setItem(LAST_SPACE_KEY, spaceId);
  } catch {
    // Private window: the app falls back to the member's first Space.
  }
}

const spaceHostsOn = import.meta.env.VITE_SPACE_HOSTS === 'true';

/**
 * Where to open another Space. On a Space's own address that Space's address (the app's own if that name has no
 * address), since this address always opens its own Space; anywhere else the path, after rememberSpace.
 */
export function otherSpaceUrl(other: Pick<MySpace, 'slug'>, path = '/today', onAddress = addressSlug() !== null): string {
  if (!onAddress) return path;
  const host = `${other.slug}.${SPACE_DOMAIN}`;
  return `https://${spaceSlugFromHost(host) ? host : APP_HOST}${path}`;
}

/** MT-08: the Space this address is for, or null on the app's own address and while Space addresses are off. */
export const addressSlug = (hostname = window.location.hostname, on = spaceHostsOn): string | null => (on ? spaceSlugFromHost(hostname) : null);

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
