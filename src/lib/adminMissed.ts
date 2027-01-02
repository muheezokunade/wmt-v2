import { useQuery, type QueryClient } from '@tanstack/react-query';
import { everyRow } from './everyRow';
import { peopleOrNone } from './people';
import { adminCountsKey } from './adminPages';
import { adminMembersKey } from './adminMembers';
import { supabase } from './supabase';
import { naira, type MissKind, type MissStatus } from './missed';
import { formatDateTimeIn } from './time';
import type { UndoneDay } from './undoMissed';

/** The admin missed-day queue (A-01; 07 C5, C21; canvas "Admin console · Missed days"). */
export type QueueItem = {
  id: string;
  owner_id: string;
  member_id: string;
  day: string;
  kind: MissKind;
  due_at: string;
  min_seconds: number | null;
  amount_kobo: number | null;
  status: MissStatus;
  note: string | null;
  submitted_at: string | null;
  submitted_via?: 'app' | 'whatsapp' | null;
  bailed_at: string | null;
  confirmed_at: string | null;
  /** An admin cleared it (clear_missed_items): nothing else ever sets this. */
  cleared_at?: string | null;
  file_id: string | null;
  owner: { first_name: string | null; time_zone: string };
  member: { first_name: string | null };
  file: { duration_seconds: number | null; mime: string } | null;
  pct: number | null;
};

export type Queue = { items: QueueItem[]; blocked3: Array<{ user_id: string; first_name: string | null }> };

export const queueKey = (spaceId: string) => ['admin-missed', spaceId] as const;

/** The ids go in the web address, which can only be so long, so 100 at a time. A part that can't be read is left out, as before. */
async function inParts(ids: string[], read: (ids: string[]) => PromiseLike<{ data: unknown[] | null }>): Promise<unknown[]> {
  const parts = Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) => ids.slice(i * 100, (i + 1) * 100));
  return (await Promise.all(parts.map(read))).flatMap((a) => a.data ?? []);
}

/** MISSED-TABS: how far back the Confirmed and Cleared tabs go. */
export const SETTLED_DAYS = 30;
const settledSince = (now = Date.now()) => new Date(now - SETTLED_DAYS * 86_400_000).toISOString();

/**
 * MISSED-TABS: what's still to do, and what an admin confirmed or cleared, or coins paid for, since then. What the
 * system put aside isn't listed.
 */
export const queueFilter = (since: string) => ['status.in.(open,submitted)', `and(status.eq.confirmed,confirmed_at.gte.${since})`,
  `and(status.eq.bailed_out,bailed_at.gte.${since})`, `and(status.in.(confirmed,void),cleared_at.gte.${since})`].join(',');

/** Open and submitted items, and those confirmed, cleared or paid with coins in the last 30 days. */
export function useMissedQueue(spaceId: string) {
  return useQuery({
    queryKey: queueKey(spaceId),
    refetchInterval: 60_000,
    queryFn: async (): Promise<Queue> => {
      const db = supabase();
      // A month with many missed days is over 1,000 rows, so everything here is read in full (FULL-QUEUE).
      const rows = await everyRow<Omit<QueueItem, 'owner' | 'member' | 'file' | 'pct'>>((from, to) => db
        .from('miss_items')
        .select('id, owner_id, member_id, day, kind, due_at, min_seconds, amount_kobo, status, note, submitted_at, submitted_via, bailed_at, confirmed_at, cleared_at, file_id')
        .eq('space_id', spaceId)
        .or(queueFilter(settledSince()))
        .order('due_at').order('id').range(from, to));
      const people = rows.flatMap((r) => [r.owner_id, r.member_id]);
      // Only what's still to do opens, or says how the day scored.
      const todo = rows.filter(toDo);
      const files = [...new Set(todo.map((r) => r.file_id).filter((f): f is string => Boolean(f)))];
      const members = [...new Set(todo.map((r) => r.member_id))];
      const days = [...new Set(todo.map((r) => r.day))];
      const since = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10);
      const [byId, fileRows, results, blocked] = await Promise.all([
        peopleOrNone(people),
        inParts(files, (ids) => db.from('files').select('id, duration_seconds, mime').in('id', ids)),
        // Only the days on the list: one item left open for weeks mustn't bring every day since, and a member who moved has months of them.
        // PRAYERS-APART: through admin_day_pcts, which gives no % for a day missed for a compulsory item.
        inParts(members, (ids) => everyRow((from, to) => db.rpc('admin_day_pcts', { p_space: spaceId, p_members: ids, p_days: days })
          .order('user_id').order('day').range(from, to)).then((data) => ({ data }), () => ({ data: [] }))),
        everyRow<{ user_id: string }>((from, to) => db.from('day_results').select('user_id, day').eq('space_id', spaceId).eq('blocked', true).gte('day', since)
          .order('user_id').order('day').range(from, to)).catch(() => []),
      ]);
      const fileById = new Map((fileRows as Array<{ id: string; duration_seconds: number | null; mime: string }>).map((f) => [f.id, f]));
      const pctOf = new Map((results as Array<{ user_id: string; day: string; pct: number }>).map((r) => [`${r.user_id}:${r.day}`, r.pct]));
      const blockedDays = new Map<string, number>();
      for (const b of blocked) blockedDays.set(b.user_id, (blockedDays.get(b.user_id) ?? 0) + 1);
      return {
        items: rows.map((r) => ({
          ...r,
          owner: { first_name: byId.get(r.owner_id)?.first_name ?? null, time_zone: byId.get(r.owner_id)?.time_zone ?? 'Africa/Lagos' },
          member: { first_name: byId.get(r.member_id)?.first_name ?? null },
          file: r.file_id ? (fileById.get(r.file_id) ?? null) : null,
          pct: pctOf.get(`${r.member_id}:${r.day}`) ?? null,
        })),
        blocked3: [...blockedDays.entries()].filter(([, n]) => n >= 3).map(([user_id]) => ({ user_id, first_name: byId.get(user_id)?.first_name ?? null })),
      };
    },
  });
}

/** Still to do: owed, or sent and waiting for an admin. */
export const toDo = (i: Pick<QueueItem, 'status'>) => i.status === 'open' || i.status === 'submitted';
/** Waiting for this admin. Nobody confirms their own, so theirs isn't counted, as Admin home's number (admin_waiting). */
export const toConfirm = (i: QueueItem, userId: string | null) => i.status === 'submitted' && !isOwnItem(i, userId);

export type SettledHow = 'confirmed' | 'cleared' | 'undone' | 'coins';
/** One line of the Confirmed or the Cleared tab. `item` is missing for a whole day undone. */
export type Settled = { key: string; how: SettledHow; at: string; name: string | null; day: string; item?: QueueItem };
const newest = (a: Settled, b: Settled) => b.at.localeCompare(a.at) || a.key.localeCompare(b.key);

/**
 * MISSED-TABS: the two tabs to read. An item is in one only, for what an admin did or coins paid. What the system put aside
 * isn't listed. An admin always gives a reason for undoing a day, and the days that followed carry it too.
 */
export function settledLists(items: QueueItem[], undone: UndoneDay[], now = Date.now()): { confirmed: Settled[]; cleared: Settled[] } {
  const since = now - SETTLED_DAYS * 86_400_000;
  const confirmed: Settled[] = [], cleared: Settled[] = [];
  for (const i of items) {
    const line = (how: SettledHow, at: string): Settled => ({ key: i.id, how, at: new Date(at).toISOString(), name: i.owner.first_name, day: i.day, item: i });
    if (i.cleared_at && (i.status === 'void' || i.status === 'confirmed')) cleared.push(line('cleared', i.cleared_at));
    else if (i.status === 'confirmed' && i.confirmed_at) confirmed.push(line('confirmed', i.confirmed_at));
    else if (i.status === 'bailed_out' && i.bailed_at) cleared.push(line('coins', i.bailed_at));
  }
  for (const d of undone) {
    if (d.reason) cleared.push({ key: `${d.member.id}:${d.day}`, how: 'undone', at: new Date(d.undone_at).toISOString(), name: d.member.first_name, day: d.day });
  }
  const recent = (l: Settled) => Date.parse(l.at) >= since;
  return { confirmed: confirmed.filter(recent).sort(newest), cleared: cleared.filter(recent).sort(newest) };
}

/**
 * MISSED-TABS: what an admin just confirmed or cleared leaves To do at once, before anything is read again. Then the list,
 * Admin home's number and who can't tick are read again behind it.
 */
export function settleInQueue(client: QueryClient, spaceId: string, ids: string[], how: 'confirmed' | 'cleared'): void {
  const at = new Date().toISOString();
  client.setQueryData<Queue>(queueKey(spaceId), (old) => old && { ...old, items: old.items.map((i) => {
    if (!ids.includes(i.id)) return i;
    const sent = i.status === 'submitted';
    return { ...i, status: sent ? 'confirmed' as const : 'void' as const, confirmed_at: sent ? at : i.confirmed_at, cleared_at: how === 'cleared' ? at : null };
  }) });
  void readAgain(client, spaceId);
}
/** After anything an admin decides here: this list, Admin home's number, and who can't tick. */
export const readAgain = (client: QueryClient, spaceId: string) =>
  Promise.all([queueKey(spaceId), adminCountsKey(spaceId), adminMembersKey(spaceId)].map((key) => client.invalidateQueries({ queryKey: key })));

export async function reviewItem(itemId: string, accept: boolean, note?: string): Promise<void> {
  const { error } = await supabase().rpc('review_miss_item', { p_item: itemId, p_accept: accept, p_note: note ?? null });
  if (error) throw new Error(error.message);
}

/** CLEAR-OWED: what one missed day still asks for, sent or not, except the admin's own. CLEAR-SOME: only `items`, when given. */
export async function clearMissedDay(spaceId: string, memberId: string, day: string, items?: string[]): Promise<{ cleared: number; kept_own: number }> {
  const { data, error } = await supabase().rpc('clear_missed_items', { p_space: spaceId, p_member: memberId, p_day: day, ...(items ? { p_items: items } : {}) });
  if (error) throw new Error(error.message);
  return data as { cleared: number; kept_own: number };
}

/** What Clear would settle: not sent yet, or sent and waiting for an admin. Nobody clears their own. */
export function clearable(items: QueueItem[], memberId: string, day: string, userId: string | null): QueueItem[] {
  return unsettled(items, memberId, day).filter((i) => !isOwnItem(i, userId));
}
/** What the day still waits for, the admin's own part too. */
export const unsettled = (items: QueueItem[], memberId: string, day: string): QueueItem[] =>
  items.filter((i) => i.member_id === memberId && i.day === day && (i.status === 'open' || i.status === 'submitted'));

/** "Halimah's voice note", "Halimah's ₦5,000 donation", "the buddy voice note from Zainab", or "your own voice note". */
export function owedWords(i: QueueItem, userId: string | null): string {
  if (isOwnItem(i, userId)) return i.kind === 'donation' ? `your own ${naira(i.amount_kobo ?? 0)} donation` : i.kind === 'buddy_note' ? 'your own buddy voice note' : 'your own voice note';
  if (i.kind === 'buddy_note') return `the buddy voice note from ${i.owner.first_name ?? 'their buddy'}`;
  return `${i.member.first_name ?? 'The member'}’s ${i.kind === 'donation' ? `${naira(i.amount_kobo ?? 0)} donation` : 'voice note'}`;
}

const listed = (words: string[]) => (words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : (words[0] ?? ''));

/**
 * CLEAR-SOME: what a missed day still asks for once the rest is cleared, and whether ticking stays paused for it. It speaks
 * only of that day: something else can pause ticking too. Empty when nothing is left.
 */
export function leftWords(left: QueueItem[], userId: string | null, now = Date.now()): string {
  const owed = left.filter((i) => i.status === 'open');
  const sent = left.filter((i) => i.status === 'submitted');
  const late = owed.filter((i) => itemState(i, now) === 'overdue');
  const who = [...new Set(late.map((i) => (isOwnItem(i, userId) ? 'you' : (i.owner.first_name ?? 'a member'))))];
  return [
    owed.length > 0 && `Still owed: ${listed(owed.map((i) => `${owedWords(i, userId)}${late.includes(i) ? '' : `, by ${formatDateTimeIn(new Date(i.due_at), i.owner.time_zone)}`}`))}.`,
    late.length > 0 ? `Ticking stays paused for ${listed(who)} until ${late.length === 1 ? 'that’s' : 'those are'} done.` : owed.length > 0 && `${owed.length === 1 ? 'It pauses' : 'They pause'} ticking only if late.`,
    sent.length > 0 && `Still to confirm: ${listed(sent.map((i) => owedWords(i, userId)))}.`,
  ].filter(Boolean).join(' ');
}

export function clearErrorMessage(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err ?? '');
  if (message.includes('nothing_owed')) return 'Nothing is owed for that day any more. Close this and look again.';
  if (message.includes('wrong_items')) return 'That day has changed. Close this and look again.';
  if (message.includes('own_item')) return 'What’s left for that day is yours. Another admin clears it.';
  if (message.includes('not_allowed')) return 'Only the group’s owner and admins can do that.';
  if (message.includes('space_paused')) return 'This group is paused, so nothing can change until it’s back.';
  if (/network|fetch|timeout/i.test(message)) return 'No connection. Check your internet and try again.';
  return 'Something went wrong. Please try again.';
}

/**
 * QA-1i (#27, 19 Dec): what an admin reads when Confirm or Ask again is refused, in place of
 * "Something went wrong". review_miss_item refuses an admin's own item (not_allowed): nobody confirms
 * their own, so another admin does.
 */
export function reviewErrorMessage(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err ?? '');
  if (message.includes('not_submitted')) return 'That item has changed. Refresh and look again.';
  if (message.includes('not_allowed')) return 'You can’t confirm this one: it’s yours, or you’re no longer an admin here. Another admin confirms it.';
  if (/network|fetch|timeout/i.test(message)) return 'No connection. Check your internet and try again.';
  return 'Something went wrong. Please try again.';
}

/** QA-1i: an item an admin owes themself. Nobody confirms their own, so it shows no Confirm or Ask again. */
export function isOwnItem(item: Pick<QueueItem, 'owner_id'>, userId: string | null | undefined): boolean {
  return !!userId && item.owner_id === userId;
}

export type ItemState = 'overdue' | 'to_confirm' | 'due' | 'bailed' | 'confirmed';
/** Where an item stands for the admin. */
export function itemState(item: Pick<QueueItem, 'status' | 'due_at' | 'submitted_at'>, now = Date.now()): ItemState {
  if (item.status === 'bailed_out') return 'bailed';
  if (item.status === 'confirmed') return 'confirmed';
  if (item.status === 'submitted') return 'to_confirm';
  return Date.parse(item.due_at) <= now ? 'overdue' : 'due';
}

// #27, 12 Dec (Reviewer): at beta scale the item to act on sat at the bottom of 348 rows. The queue
// is grouped by member and missed day, the most urgent group first (to confirm, then overdue).
const RANK: Record<ItemState, number> = { to_confirm: 0, overdue: 1, due: 2, bailed: 3, confirmed: 4 };
export type QueueGroup = { key: string; name: string; day: string; pct: number | null; items: QueueItem[]; rank: number; at: number };

export function groupQueue(items: QueueItem[], now: number): QueueGroup[] {
  const groups = new Map<string, QueueGroup>();
  for (const i of items) {
    const key = `${i.member_id}:${i.day}`;
    const g = groups.get(key) ?? { key, name: i.member.first_name ?? 'A member', day: i.day, pct: i.pct, items: [], rank: 9, at: Infinity };
    const rank = RANK[itemState(i, now)];
    // Within the most urgent kind: the longest waiting first (sent earliest, or due earliest).
    const at = Date.parse(rank === 0 ? (i.submitted_at ?? i.due_at) : i.due_at);
    if (rank < g.rank || (rank === g.rank && at < g.at)) Object.assign(g, { rank, at });
    g.items.push(i);
    groups.set(key, g);
  }
  for (const g of groups.values()) g.items.sort((a, b) => RANK[itemState(a, now)] - RANK[itemState(b, now)] || a.due_at.localeCompare(b.due_at));
  return [...groups.values()].sort((a, b) => a.rank - b.rank || a.at - b.at || a.name.localeCompare(b.name));
}

/** "Quinn ×24, Aisha": the same first name once, with how many members share it. */
export function namesOnce(names: Array<string | null>): string {
  const counts = new Map<string, number>();
  for (const n of names) counts.set(n ?? 'A member', (counts.get(n ?? 'A member') ?? 0) + 1);
  return [...counts.entries()].map(([n, c]) => (c > 1 ? `${n} ×${c}` : n)).join(', ');
}
