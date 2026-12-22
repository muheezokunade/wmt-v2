import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';

/**
 * UX-ADMIN, getting around (M-60, M-63, N-121; #27 22 Dec): every admin page, in one place, grouped as the admin
 * home and the laptop menu show them. One name each. Who sees a page is decided by `show` from what the app
 * already knows about the person and the group.
 */
export type AdminWho = {
  admin: boolean; // owner or admin
  moderator: boolean; // moderator (the moderation queue only)
  ownerSettings: boolean;
  platform: boolean;
  shop: boolean; // the coin shop is open in this group
  wmt: boolean; // WMT's own group (the Join page sign-ups and the merch store)
};
export type AdminPage = { to: string; label: string; subline: string; show: (w: AdminWho) => boolean };
export type AdminGroup = { title: string; pages: AdminPage[] };

const admin = (w: AdminWho) => w.admin;
export const ADMIN_GROUPS: AdminGroup[] = [
  {
    title: 'People',
    pages: [
      { to: '/admin/members', label: 'Members', subline: 'Everyone’s week, family, buddy and membership', show: admin },
      { to: '/admin/families', label: 'Families', subline: 'Build families and pair buddies', show: admin },
      { to: '/admin/invites', label: 'Invites', subline: 'Who brought whom, and their coins', show: admin },
      { to: '/admin/signed-up', label: 'Who signed up', subline: 'Everyone from the 2027 Join page', show: (w) => w.admin && w.wmt },
    ],
  },
  {
    title: 'Days',
    pages: [
      { to: '/admin/missed-days', label: 'Missed days', subline: 'Confirm voice notes and donation proofs', show: admin },
      { to: '/admin/extensions', label: 'Extensions', subline: 'Requests for more time', show: admin },
      { to: '/admin/pause-requests', label: 'Pause requests', subline: 'Approve or not, with their history', show: admin },
      { to: '/admin/slept-off', label: 'Slept-off days', subline: 'Who reopened a missed day this month', show: admin },
      { to: '/admin/free-days', label: 'Free days', subline: 'Eid and other days that don’t count', show: admin },
    ],
  },
  {
    title: 'Money',
    pages: [
      { to: '/admin/payments', label: 'Payments', subline: 'Membership fees, refunds and exports', show: admin },
      { to: '/admin/shop', label: 'Coin shop', subline: 'Requests and rewards', show: (w) => w.admin && w.shop },
      { to: '/admin/store', label: 'Merch store', subline: 'Products, orders and delivery', show: (w) => w.admin && w.wmt },
    ],
  },
  {
    title: 'Community',
    pages: [
      { to: '/admin/events', label: 'Events', subline: 'Set up events and see who registered', show: admin },
      { to: '/community/moderation', label: 'Moderation queue', subline: 'Reported Community posts to review', show: (w) => w.admin || w.moderator },
    ],
  },
  {
    title: 'Setup',
    pages: [
      { to: '/admin/space', label: 'Space settings', subline: 'Its name, rules, price and invite links', show: (w) => w.ownerSettings },
      { to: '/admin/problems', label: 'Problems', subline: 'What members reported from Settings', show: admin },
      { to: '/admin/platform', label: 'All Spaces', subline: 'Every Space on WMT: prices, pausing', show: (w) => w.platform },
    ],
  },
];

/** The groups and pages this person can open; empty groups are left out. */
export function adminGroupsFor(who: AdminWho): AdminGroup[] {
  return ADMIN_GROUPS.map((g) => ({ ...g, pages: g.pages.filter((p) => p.show(who)) })).filter((g) => g.pages.length > 0);
}

/** "Needs you" on the admin home: how many wait in each queue. A count that can't be read is left out. */
export type AdminCounts = { missed: number | null; extensions: number | null; pauses: number | null; problems: number | null; shop: number | null };
export const adminCountsKey = (spaceId: string) => ['admin-counts', spaceId] as const;

export function useAdminCounts(spaceId: string, enabled: boolean, shopOpen: boolean) {
  return useQuery({
    queryKey: [...adminCountsKey(spaceId), shopOpen],
    enabled,
    refetchInterval: 60_000,
    queryFn: async (): Promise<AdminCounts> => {
      const db = supabase();
      const count = async (query: PromiseLike<{ count: number | null; error: unknown }>) => {
        const { count: n, error } = await query;
        return error ? null : (n ?? 0);
      };
      const [missed, extensions, pauses, problems, shop] = await Promise.all([
        count(db.from('miss_items').select('id', { count: 'exact', head: true }).eq('space_id', spaceId).eq('status', 'submitted')),
        count(db.from('extension_requests').select('id', { count: 'exact', head: true }).eq('space_id', spaceId).eq('status', 'pending')),
        count(db.from('pause_requests').select('id', { count: 'exact', head: true }).eq('space_id', spaceId).eq('status', 'waiting')),
        count(db.from('problem_reports').select('id', { count: 'exact', head: true }).eq('space_id', spaceId).is('handled_at', null)),
        shopOpen
          ? count(db.from('shop_redemptions').select('id', { count: 'exact', head: true }).eq('space_id', spaceId).eq('status', 'requested'))
          : Promise.resolve(null),
      ]);
      return { missed, extensions, pauses, problems, shop };
    },
  });
}

/** The "Needs you" rows, most urgent first, each with its count. */
export function needsYou(counts: AdminCounts | undefined, who: AdminWho): Array<{ to: string; label: string; count: number }> {
  if (!counts || !who.admin) return [];
  const rows: Array<{ to: string; label: string; count: number | null }> = [
    { to: '/admin/missed-days', label: 'Voice notes and proofs to confirm', count: counts.missed },
    { to: '/admin/extensions', label: 'Requests for more time', count: counts.extensions },
    { to: '/admin/pause-requests', label: 'Pause requests', count: counts.pauses },
    { to: '/admin/problems', label: 'Problems reported', count: counts.problems },
    { to: '/admin/shop', label: 'Coin shop requests', count: who.shop ? counts.shop : null },
  ];
  return rows.filter((r): r is { to: string; label: string; count: number } => r.count !== null);
}
