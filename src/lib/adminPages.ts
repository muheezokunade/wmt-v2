import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';

/**
 * UX-ADMIN, getting around (M-60, M-63, N-121; #27 22 Dec): every admin page, in one place, grouped as the admin
 * home and the laptop menu show them. One name each. Who sees a page is decided by `show` from what the app
 * already knows about the person and the group.
 */
export type AdminWho = {
  admin: boolean; // owner or admin
  owner: boolean; // the group's owner (requests for more time, and WMT's sign-ups switch)
  moderator: boolean; // moderator (the moderation queue only)
  ownerSettings: boolean;
  platform: boolean;
  shop: boolean; // the coin shop is open in this group
  wmt: boolean; // WMT's own group (the Join page sign-ups and the merch store)
};
export type AdminPage = { to: string; label: string; subline: string; show: (w: AdminWho) => boolean; sublineFor?: (w: AdminWho) => string };
export type AdminGroup = { title: string; pages: AdminPage[] };

const admin = (w: AdminWho) => w.admin;
/** OWNER-ONLY (800000): money, contact details and setup are the owner's. */
const owner = (w: AdminWho) => w.owner;
export const ADMIN_GROUPS: AdminGroup[] = [
  {
    title: 'People',
    pages: [
      { to: '/admin/members', label: 'Members', subline: 'Everyone’s week, family, buddy and membership', show: admin },
      { to: '/admin/families', label: 'Families', subline: 'Build families and pair buddies', show: admin },
      { to: '/admin/invites', label: 'Invites', subline: 'Who brought whom, and their coins', show: admin },
      { to: '/admin/signed-up', label: 'Who signed up', subline: 'Everyone from the 2027 Join page', show: (w) => w.admin && w.wmt },
      { to: '/admin/sign-ups', label: 'Open or close sign-ups', subline: 'WMT 2027', show: (w) => w.owner && w.wmt },
    ],
  },
  {
    title: 'Days',
    pages: [
      { to: '/admin/missed-days', label: 'Missed days', subline: 'Confirm voice notes and donation proofs', show: admin },
      { to: '/admin/extensions', label: 'Extensions', subline: 'Requests for more time', show: admin },
      { to: '/admin/requests', label: 'Requests', subline: 'Pauses and action changes, with their history', show: admin },
      { to: '/admin/slept-off', label: 'Slept-off days', subline: 'Who reopened a missed day', show: admin },
      { to: '/admin/free-days', label: 'Free days', subline: 'Eid and other days that don’t count', show: owner },
    ],
  },
  {
    title: 'Money',
    pages: [
      { to: '/admin/payments', label: 'Payments', subline: 'Membership fees, refunds and exports', show: owner },
      { to: '/admin/shop', label: 'Shop requests', subline: 'Requests, rewards and stock', show: (w) => w.admin && w.shop },
      { to: '/admin/store', label: 'Merch store', subline: 'Products, orders and delivery', show: (w) => w.admin && w.wmt },
    ],
  },
  {
    title: 'Community',
    pages: [
      // OWNER-ONLY: an admin sees how many registered, not who.
      { to: '/admin/events', label: 'Events', subline: 'Set up events and see who registered', show: admin,
        sublineFor: (w) => (w.owner ? 'Set up events and see who registered' : 'Set up events and see how many registered') },
      { to: '/community/moderation', label: 'Moderation queue', subline: 'Reported Community posts to review', show: (w) => w.admin || w.moderator },
    ],
  },
  {
    title: 'Setup',
    pages: [
      { to: '/admin/space', label: 'Group settings', subline: 'Its name, rules, price and invite links', show: (w) => w.ownerSettings },
      { to: '/admin/problems', label: 'Problems', subline: 'What members reported from Settings', show: admin },
      { to: '/admin/platform', label: 'All groups', subline: 'Every group on WMT: prices, pausing', show: (w) => w.platform },
    ],
  },
];

/** The groups and pages this person can open; empty groups are left out. */
export function adminGroupsFor(who: AdminWho): AdminGroup[] {
  return ADMIN_GROUPS.map((g) => ({ ...g, pages: g.pages.filter((p) => p.show(who)).map((p) => (p.sublineFor ? { ...p, subline: p.sublineFor(who) } : p)) }))
    .filter((g) => g.pages.length > 0);
}

/**
 * "Needs you" on the admin home: how many wait in each queue. A count that can't be read is `null`; `needsYou` says
 * whether every count it needed was read, so nothing claims "nothing is waiting" when it couldn't check.
 */
export type AdminCounts = {
  /** Community posts someone reported and nobody has looked at. */
  reports: number | null;
  missed: number | null; extensions: number | null; pauses: number | null; changes: number | null; problems: number | null; shop: number | null;
};
export const adminCountsKey = (spaceId: string) => ['admin-counts', spaceId] as const;

export function useAdminCounts(spaceId: string, enabled: boolean, shopOpen: boolean, owner: boolean) {
  return useQuery({
    queryKey: [...adminCountsKey(spaceId), shopOpen, owner],
    enabled,
    refetchInterval: 60_000,
    queryFn: async (): Promise<AdminCounts> => {
      const db = supabase();
      const count = async (query: PromiseLike<{ count: number | null; error: unknown }>) => {
        try {
          const { count: n, error } = await query;
          return error ? null : (n ?? 0);
        } catch {
          return null; // no connection: not read
        }
      };
      const waiting = (table: string, status: string) =>
        count(db.from(table).select('id', { count: 'exact', head: true }).eq('space_id', spaceId).eq('status', status));
      const reported = async () => {
        try {
          const { data, error } = await db.rpc('community_review_queue', { p_space: spaceId });
          return error || !Array.isArray(data) ? null : data.length;
        } catch {
          return null;
        }
      };
      const [reports, missed, extensions, pauses, changes, problems, shop] = await Promise.all([
        reported(),
        waiting('miss_items', 'submitted'),
        // Only the owner decides requests for more time, so only she is counted for them.
        owner ? waiting('extension_requests', 'pending') : Promise.resolve(null),
        waiting('pause_requests', 'waiting'),
        waiting('action_requests', 'waiting'),
        count(db.from('problem_reports').select('id', { count: 'exact', head: true }).eq('space_id', spaceId).is('handled_at', null)),
        shopOpen ? waiting('shop_redemptions', 'requested') : Promise.resolve(null),
      ]);
      return { reports, missed, extensions, pauses, changes, problems, shop };
    },
  });
}

/** EMAIL-LIMIT: from this many people sent a sign-in code in 24 hours, the admin home says so (about 1.2 emails each, of 100). */
export const CODES_WARN = 70;

/** How many people were sent a sign-in code by email in the last 24 hours; null when it can't be read. */
export function useSignInCodes(spaceId: string, enabled: boolean) {
  return useQuery({
    queryKey: ['admin-sign-in-codes', spaceId],
    enabled,
    refetchInterval: 60_000,
    retry: false,
    queryFn: async (): Promise<number | null> => {
      const { data, error } = await supabase().rpc('admin_sign_in_codes', { p_space: spaceId });
      return error || typeof data !== 'number' ? null : data;
    },
  });
}

export type NeedsYouRow = { to: string; label: string; count: number };
/**
 * The "Needs you" rows this person decides, most urgent first, each with what was read, and whether every count was
 * read (`complete`). Requests for more time are the owner's; the coin shop's only while it's open. Requests are pauses
 * plus action changes: if only one half was read, that half shows, and the whole isn't complete.
 * LAUNCH-EVENING: a reported post first, since everyone can see it; `noFamily` is how many members have no family
 * (null when it couldn't be read).
 */
export function needsYou(counts: AdminCounts | undefined, who: AdminWho, noFamily: number | null = 0): { rows: NeedsYouRow[]; complete: boolean } {
  if (!counts || !who.admin) return { rows: [], complete: Boolean(counts) };
  const halves = [counts.pauses, counts.changes];
  const read = halves.filter((n): n is number => n !== null);
  const wanted: Array<{ to: string; label: string; count: number | null; whole: boolean }> = [
    { to: '/community/moderation', label: 'Reported posts and messages', count: counts.reports, whole: counts.reports !== null },
    { to: '/admin/missed-days', label: 'Voice notes and proofs to confirm', count: counts.missed, whole: counts.missed !== null },
    ...(who.owner ? [{ to: '/admin/extensions', label: 'Requests for more time', count: counts.extensions, whole: counts.extensions !== null }] : []),
    { to: '/admin/requests', label: 'Pauses and action changes', count: read.length ? read.reduce((a, b) => a + b, 0) : null, whole: read.length === halves.length },
    { to: '/admin/families', label: 'Members with no family', count: noFamily, whole: noFamily !== null },
    { to: '/admin/problems', label: 'Problems reported', count: counts.problems, whole: counts.problems !== null },
    ...(who.shop ? [{ to: '/admin/shop', label: 'Shop requests', count: counts.shop, whole: counts.shop !== null }] : []),
  ];
  return {
    rows: wanted.flatMap((r) => (r.count === null ? [] : [{ to: r.to, label: r.label, count: r.count }])),
    complete: wanted.every((r) => r.whole),
  };
}
