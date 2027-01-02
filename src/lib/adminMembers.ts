import { paidTo } from './adminPayments';
import { useQuery } from '@tanstack/react-query';
import { familyName } from './families';
import { loadPeople } from './people';
import { supabase } from './supabase';

/** The admin Members screen (A-02; 07 C21; canvas AdminMembers): admin_members() in one read. */
export type MemberStatus = 'on_track' | 'at_risk' | 'blocked' | 'quiet' | 'inactive';
export type AdminMember = {
  user_id: string;
  first_name: string | null;
  gender: 'brother' | 'sister' | null;
  email: string | null;
  role: 'owner' | 'admin' | 'mentor' | 'moderator' | 'member';
  membership_status: 'active' | 'left' | 'removed' | 'deactivated';
  joined_at: string;
  time_zone: string;
  family_id: string | null;
  family_name: string | null;
  buddy_id: string | null;
  buddy_name: string | null;
  /** SOLO: an admin set them as solo (a buddy, no family). Undefined before 920000. */
  solo?: boolean;
  avg7: number | null;
  missed7: number;
  blocked: boolean;
  quiet_days: number;
  xp: number;
  coins: number;
  streak: number;
  leave_left: number | null;
  subscription_status: 'trialing' | 'active' | 'past_due' | 'blocked' | 'paused' | 'cancelled' | 'ended' | null;
  trial_ends_at: string | null;
  /** NEWCOMERS (891000): the free days start on this day, later than the first tick. Null otherwise. */
  free_from?: string | null;
  current_period_end: string | null;
  grace_ends_at: string | null;
  pardon_reviewer: boolean;
  /** NEWCOMERS (890000): false while they haven't finished setting up (the rules not accepted). Undefined before it. */
  set_up?: boolean;
  /** MEMBERS-FILTERS (897600): the last day of today's full pause; null when not on one. */
  paused_until?: string | null;
  /**
   * MEMBERS-FILTERS: an active member, not on a full pause, with no action or prayer to tick today, and why where admins
   * may know it. Null when they have something to tick (or when their own excused days set it aside: nobody is told).
   */
  nothing_to_tick?: { why: 'no_goals' | 'starts' | 'paused' | null; on?: string | null } | null;
  /** MEMBERS-FILTERS: the owner's Members screen only (numbers = true); the read is logged. Null: no number. */
  whatsapp?: string | null;
  status: MemberStatus;
  /** NO-FEE (930000): the owner has made this membership free. The reason is the owner's alone. Missing before 930000. */
  fee_free?: boolean;
};

export const adminMembersKey = (spaceId: string) => ['admin-members', spaceId] as const;

/**
 * MEMBERS-FILTERS: `numbers` asks for the WhatsApp numbers too (the owner's Members screen). The database gives them to
 * the owner only and logs each such read, so that list is read when the screen opens and after a change, not on refocus.
 */
export function useAdminMembers(spaceId: string, enabled = true, numbers = false) {
  return useQuery({
    queryKey: numbers ? [...adminMembersKey(spaceId), 'numbers'] : adminMembersKey(spaceId),
    enabled,
    ...(numbers ? { refetchOnWindowFocus: false, refetchOnReconnect: false } : {}),
    queryFn: async (): Promise<AdminMember[]> => {
      const { data, error } = await supabase().rpc('admin_members', numbers ? { p_space: spaceId, p_numbers: true } : { p_space: spaceId });
      if (error) throw error;
      return (data ?? []) as AdminMember[];
    },
  });
}

/**
 * OLD-AND-NEW (Muheez, 1 January): the old app's members were moved here between 15 December and the morning of 26 December,
 * so the day they "joined" is the day they were moved. None of them is new. The first sign-up here came after this.
 */
export const MOVE_ENDED = Date.parse('2026-12-26T09:00:00+01:00');
/** Joined less than this many days ago, and not moved from the old app. */
const joinedWithin = (joinedAt: string, days: number, now: number) => {
  const joined = Date.parse(joinedAt);
  return joined >= MOVE_ENDED && now - joined < days * 86_400_000;
};
/** MEMBERS-FILTERS: signed up here in the last 30 days, their first month. Everyone else who is active is "Existing". */
export const NEW_DAYS = 30;
export const isNew = (m: Pick<AdminMember, 'status' | 'joined_at'>, now = Date.now()) =>
  m.status !== 'inactive' && joinedWithin(m.joined_at, NEW_DAYS, now);
export const isExisting = (m: Pick<AdminMember, 'status' | 'joined_at'>, now = Date.now()) => m.status !== 'inactive' && !isNew(m, now);
/** MEMBERS-FILTERS: on a full pause today. */
export const isPaused = (m: Pick<AdminMember, 'status' | 'paused_until'>) => m.status !== 'inactive' && Boolean(m.paused_until);
/** MEMBERS-FILTERS: nothing to tick today (not someone still setting up, who has their own filter). */
export const isNothingToTick = (m: Pick<AdminMember, 'status' | 'nothing_to_tick' | 'set_up' | 'paused_until'>) =>
  m.status !== 'inactive' && Boolean(m.nothing_to_tick) && m.set_up !== false && !m.paused_until;
/** Why, where admins may know it: "No goals yet", "Starts Mon 28 Dec", "All actions paused"; null otherwise. */
export function nothingToTickReason(m: Pick<AdminMember, 'nothing_to_tick'>): string | null {
  const n = m.nothing_to_tick;
  if (!n) return null;
  if (n.why === 'no_goals') return 'No goals yet';
  if (n.why === 'paused') return 'All actions paused';
  if (n.why === 'starts' && n.on)
    return `Starts ${new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${n.on}T12:00:00Z`)).replace(',', '')}`;
  return null;
}
/** "Paused to 3 Jan". */
export const pausedToLabel = (until: string) =>
  `Paused to ${new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${until}T12:00:00Z`))}`;
/** A number to read: +234 803 123 4567 for a Nigerian one, else as it is. */
export const numberLabel = (phone: string) => {
  const ng = /^\+234(\d{3})(\d{3})(\d{4})$/.exec(phone);
  return ng ? `+234 ${ng[1]} ${ng[2]} ${ng[3]}` : phone;
};
export const whatsappLink = (phone: string) => `https://wa.me/${phone.replace(/\D/g, '')}`;

/** Dec-57: an active member in a family with no buddy yet (the Members screen's "No buddy" chip). */
export const isUnpaired = (m: Pick<AdminMember, 'status' | 'family_id' | 'buddy_id'>) => m.status !== 'inactive' && m.family_id !== null && m.buddy_id === null;
/** ADMIN-WORDS (Reviewer, #830 29 Dec 17:52): how many members can't tick now, exactly the Members screen's "Blocked" (something
 *  overdue, or a fee blocked). Missed days and Admin home show this same number. */
export const blockedCount = (members: AdminMember[]) => members.filter((m) => m.status === 'blocked').length;
/** MY-BUDDY: how many members are waiting for a buddy, for the Members row on You. */
export const unpairedCount = (members: AdminMember[]) => members.filter(isUnpaired).length;

/**
 * LAUNCH-EVENING: how many members have no family yet, which only an admin can put right. Those who run the group aren't
 * counted, and nobody is in a group that doesn't use families.
 */
export const noFamilyCount = (members: AdminMember[], usesFamilies: boolean) => usesFamilies || members.some((m) => m.family_id !== null)
  // SOLO: a solo member isn't waiting for a family, so isn't counted (the same rule as admin_waiting's no_family).
  ? members.filter((m) => m.membership_status === 'active' && m.family_id === null && !m.solo && m.role !== 'owner' && m.role !== 'admin' && m.set_up !== false).length : 0;

/** A member in a list to pick from: "Aisha · Noor". Their email too, only where another one reads the same. */
export function memberOption(m: AdminMember, all: AdminMember[]): string {
  const label = (x: AdminMember) => `${x.first_name ?? 'A member'} · ${x.family_name ? familyName(x.family_name) : x.solo ? 'solo' : 'no family'}`;
  const same = all.some((x) => x.user_id !== m.user_id && label(x) === label(m));
  return same && m.email ? `${label(m)} · ${m.email}` : label(m);
}

/** SOLO: `keepPair` keeps their buddy pair (the admin's choice); by default it ends, as before. */
export async function moveFamilyMember(userId: string, toFamily: string, reason: string, keepPair = false): Promise<void> {
  const { error } = await supabase().rpc('move_family_member', { p_user: userId, p_to: toFamily, p_reason: reason, ...(keepPair ? { p_keep_pair: true } : {}) });
  if (error) throw new Error(error.message);
}

export async function setPardonReviewer(spaceId: string, userId: string, active: boolean): Promise<void> {
  const { error } = await supabase().rpc('set_pardon_reviewer', { p_space: spaceId, p_user: userId, p_active: active });
  if (error) throw new Error(error.message);
}

const day = (iso: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' }).format(new Date(iso));

/** The Membership column (short, capitals) and the detail line. */
export function membershipLabel(m: AdminMember, now = Date.now(), lock?: string): { short: string; long: string } {
  // NO-FEE (930000): set by the owner; admins see this and nothing more (no reason, not who set it).
  if (m.fee_free) return { short: 'NO FEE', long: 'No fee' };
  switch (m.subscription_status) {
    case 'trialing': {
      // NEWCOMERS: a practice tick before the first counted day: the free days haven't started, so no "13 days left".
      if (m.free_from && Date.parse(`${m.free_from}T00:00:00`) > now) return { short: 'TRIAL', long: `Free days · start ${day(`${m.free_from}T12:00:00`)}` };
      const left = m.trial_ends_at ? Math.max(0, Math.ceil((Date.parse(m.trial_ends_at) - now) / 86_400_000)) : null;
      return { short: 'TRIAL', long: left === null ? 'Free days' : `Free days · ${left} ${left === 1 ? 'day' : 'days'} left` };
    }
    case 'active':
      return { short: 'PAID', long: m.current_period_end ? `Paid · renews ${day(m.current_period_end)}` : 'Paid' };
    case 'past_due':
      return { short: 'GRACE', long: m.grace_ends_at ? `Payment failed · grace until ${day(m.grace_ends_at)}` : 'Payment failed' };
    case 'blocked':
      return { short: 'FEE DUE', long: 'Fee due · ticking blocked' };
    case 'paused':
      return { short: 'PAUSED', long: 'Membership paused' };
    case 'cancelled': {
      // Cancelled keeps their access: to the last paid day, or the day a free trial ends, as their own page says.
      const until = m.current_period_end ?? m.trial_ends_at;
      // OWNER-ONLY: an admin isn't given the dates, only that it's cancelled.
      if (!until) return { short: 'CANCELLED', long: 'Cancelled' };
      if (until && Date.parse(until) > now) {
        return { short: 'CANCELLED', long: `Cancelled · access until ${day(m.current_period_end ? paidTo(until, now, lock) : until)}` };
      }
      return { short: 'ENDED', long: 'Membership ended' };
    }
    case 'ended':
      return { short: 'ENDED', long: 'Membership ended' };
    default:
      return { short: '—', long: 'No membership yet' };
  }
}

/** M-58: a status, in words and in the colour that says how much it needs the admin. */
export type Tone = 'bad' | 'warn' | 'good' | 'quiet';
/** Quiet this long needs the admin as much as "at risk" does. */
export const LONG_QUIET = 14;

export function statusChip(m: Pick<AdminMember, 'status' | 'quiet_days' | 'joined_at'>, now = Date.now()): { label: string; tone: Tone } {
  switch (m.status) {
    case 'blocked':
      return { label: 'Blocked', tone: 'bad' };
    case 'at_risk':
      return { label: 'At risk', tone: 'warn' };
    case 'quiet':
      return { label: `Quiet ${m.quiet_days} ${m.quiet_days === 1 ? 'day' : 'days'}`, tone: m.quiet_days >= LONG_QUIET ? 'warn' : 'quiet' };
    case 'inactive':
      return { label: 'Inactive', tone: 'quiet' };
    default:
      // N-108: a first week has too few days to call it on track beside "0%".
      return joinedWithin(m.joined_at, 7, now) ? { label: 'New', tone: 'quiet' } : { label: 'On track', tone: 'good' };
  }
}

const NEED: Record<MemberStatus, number> = { blocked: 0, at_risk: 1, quiet: 2, on_track: 3, inactive: 4 };
/** M-58: blocked first, then at risk, then quiet (the longest first), then on track; by name within each. */
export function byNeed(a: AdminMember, b: AdminMember): number {
  return NEED[a.status] - NEED[b.status]
    || (a.status === 'quiet' ? b.quiet_days - a.quiet_days : 0)
    || (a.first_name ?? '\uffff').localeCompare(b.first_name ?? '\uffff');
}

/** The line above the list: how many need the admin today, and why. */
export function needsLine(members: AdminMember[]): string {
  const count = (f: (m: AdminMember) => boolean) => members.filter(f).length;
  const blocked = count((m) => m.status === 'blocked');
  const atRisk = count((m) => m.status === 'at_risk');
  const quiet = count((m) => m.status === 'quiet' && m.quiet_days >= LONG_QUIET);
  const all = blocked + atRisk + quiet;
  if (all === 0) return 'Nobody needs you today.';
  const parts = [blocked && `${blocked} blocked`, atRisk && `${atRisk} at risk`, quiet && `${quiet} quiet for ${LONG_QUIET} days or more`].filter(Boolean);
  return `${all} ${all === 1 ? 'needs' : 'need'} you today: ${parts.join(', ')}.`;
}

// D-06 (audit, 6 Dec): support plans had functions but no screen. Owners and admins start and end them here.
export type SupportPlan = { id: string; started_on: string; mentor_id: string | null; mentor: { first_name: string | null } | null };
export const supportPlanKey = (spaceId: string, userId: string) => ['support-plan', spaceId, userId] as const;

export function useSupportPlan(spaceId: string, userId: string) {
  return useQuery({
    queryKey: supportPlanKey(spaceId, userId),
    queryFn: async (): Promise<SupportPlan | null> => {
      const { data, error } = await supabase().from('support_plans')
        .select('id, started_on, mentor_id')
        .eq('space_id', spaceId).eq('user_id', userId).is('ended_on', null)
        .order('started_on', { ascending: false }).limit(1).maybeSingle();
      if (error) throw error;
      const plan = data as Omit<SupportPlan, 'mentor'> | null;
      if (!plan) return null;
      return { ...plan, mentor: (await loadPeople([plan.mentor_id])).get(plan.mentor_id ?? '') ?? null };
    },
  });
}

export async function startSupportPlan(spaceId: string, userId: string, mentorId: string | null): Promise<void> {
  const { error } = await supabase().rpc('start_support_plan', { p_space: spaceId, p_user: userId, p_mentor: mentorId });
  if (error) throw new Error(error.message);
}

export async function endSupportPlan(planId: string): Promise<void> {
  const { error } = await supabase().rpc('end_support_plan', { p_plan: planId });
  if (error) throw new Error(error.message);
}

/** SOLO: makes a member solo (out of their family from tomorrow, their buddy pair kept) or undoes it (waiting for a family again,
 *  any pair kept). The audit log records it. */
export async function setMemberSolo(spaceId: string, userId: string, solo: boolean): Promise<void> {
  const { error } = await supabase().rpc('set_member_solo', { p_space: spaceId, p_user: userId, p_solo: solo });
  if (error) throw new Error(error.message);
}

/** SOLO: pairs two members of the group as buddies wherever they are (one family, two, or solo). Brother with brother, sister
 *  with sister, and one buddy each: `was` is the buddies the admin was shown they have now, whose pairs this one ends; a pair
 *  with anyone else is refused (pair_changed). */
export async function pairBuddies(spaceId: string, one: string, two: string, was: string[]): Promise<void> {
  const { error } = await supabase().rpc('pair_buddies', { p_space: spaceId, p_one: one, p_two: two, p_was: was });
  if (error) throw new Error(error.message);
}
