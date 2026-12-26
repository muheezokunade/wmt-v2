import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import { familyTitle } from './families';
import { dueText, noteVerb, type MissItem } from './missed';
import type { BuddyRow, MyDay } from './today';

/**
 * MY-BUDDY (Reviewer, #27, 20 Dec): who the member's primary buddy is, on Today and You.
 * Only a kind='buddy' pair counts; support pairs never show here (my_day's `buddy` flag and
 * buddyOf() both read kind='buddy' only).
 */
export const NO_BUDDY = "You don't have a buddy yet. An admin will pair you soon.";

export type Buddy = { userId: string; firstName: string; familyName: string; pct: number | null;
  /** FAMILY-MUST: MUST actions still open, when they're at 80% or more. */
  mustLeft?: number | null };

/** SOLO: one shape for "my buddy" from the database's one source (private.buddy_card). `familyName` is the buddy's family only
 *  when it's also hers; a buddy in another family, or a solo one, has none here. */
export function fromBuddyRow(row: BuddyRow | null | undefined): Buddy | null {
  if (!row) return null;
  return { userId: row.user_id, firstName: row.first_name?.trim() || 'Your buddy', familyName: row.same_family && row.family_name ? familyTitle(row.family_name) : '',
    pct: row.pct, mustLeft: row.must_left };
}

/** The primary buddy from my_day: its `buddy` (920000 on), else the family member marked buddy (before it). */
export function myBuddy(day: Pick<MyDay, 'family' | 'buddy'> | null | undefined): Buddy | null {
  if (!day) return null;
  if (day.buddy !== undefined) {
    const b = fromBuddyRow(day.buddy);
    // my_day sends a buddy in my own family without their day: it's already in `family`.
    if (b && day.buddy?.day_in_family) {
      const m = day.family?.members.find((x) => x.user_id === b.userId);
      return { ...b, pct: m?.pct ?? null, mustLeft: m?.must_left ?? null };
    }
    return b;
  }
  const family = day.family;
  if (!family) return null;
  const m = family.members.find((x) => x.buddy && !x.me);
  if (!m) return null;
  return { userId: m.user_id, firstName: m.first_name?.trim() || 'Your buddy', familyName: familyTitle(family.name), pct: m.pct, mustLeft: m.must_left };
}

/** SOLO: "my buddy" for screens that don't read my_day (You, Community, the family page and strip, Welcome), and whether
 *  she's solo. The same database function as my_day's `buddy`, so they always agree. */
export type MyBuddy = { solo: boolean; buddy: Buddy | null };
export const myBuddyKey = (spaceId: string, userId: string) => ['my-buddy', spaceId, userId] as const;
export function useMyBuddy(spaceId: string, userId: string | null) {
  return useQuery({
    queryKey: myBuddyKey(spaceId, userId ?? 'none'),
    enabled: Boolean(userId),
    staleTime: 60_000,
    queryFn: async (): Promise<MyBuddy> => {
      const { data, error } = await supabase().rpc('my_buddy', { p_space: spaceId });
      if (error) throw error;
      const row = data as { solo?: boolean; buddy?: BuddyRow | null } | null;
      return { solo: Boolean(row?.solo), buddy: fromBuddyRow(row?.buddy) };
    },
  });
}


/** `missed`: the day they missed, when I owe them a voice note, so their card says so in red, not today's % (M-14). */
export type BuddyAction = { text: string; label: string; to: string; missed?: string };

/** The voice note I owe my buddy for a day they missed, the first due. Only their buddy is told: the database shows it to nobody else in the family. */
export const owedNote = (items: MissItem[], buddyId: string | null | undefined): MissItem | null =>
  items.filter((i) => i.kind === 'buddy_note' && i.status === 'open' && i.member_id === buddyId)
    .sort((a, b) => Date.parse(a.due_at) - Date.parse(b.due_at))[0] ?? null;

/**
 * The buddy action due now: a voice note I owe them first (overdue, then due), then a note they
 * sent me to listen to, else "Check in", in the family.
 */
export function buddyAction(
  buddy: Buddy,
  owed: MissItem[],
  forMe: MissItem | null,
  timeZone: string,
  now = Date.now(),
): BuddyAction {
  const note = owedNote(owed, buddy.userId);
  if (note) {
    const overdue = Date.parse(note.due_at) <= now && !note.held;
    return {
      text: overdue
        ? `Your voice note to ${buddy.firstName} is overdue.`
        : `Send ${buddy.firstName} a voice note by ${dueText(note.due_at, timeZone, now)}.`,
      label: `${noteVerb()} voice note`,
      to: `/today/item/${note.id}`,
      missed: note.day,
    };
  }
  if (forMe) {
    return { text: `${buddy.firstName} sent you a voice note.`, label: 'Listen', to: `/today/item/${forMe.id}` };
  }
  return { text: '', label: 'Check in', to: '/community/family' };
}

export const buddyNoteForMeKey = (spaceId: string, userId: string) => ['buddy-note-for-me', spaceId, userId] as const;

/** The newest voice note my buddy sent me for yesterday or today (sent, or confirmed by an admin). */
export function useBuddyNoteForMe(spaceId: string, userId: string | null, buddyId: string | null, day: string | undefined) {
  return useQuery({
    queryKey: buddyNoteForMeKey(spaceId, userId ?? 'none'),
    enabled: Boolean(userId && buddyId && day),
    refetchInterval: 60_000,
    queryFn: async (): Promise<MissItem | null> => {
      const since = new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
      const { data, error } = await supabase()
        .from('miss_items')
        .select('id, space_id, owner_id, member_id, day, kind, due_at, min_seconds, amount_kobo, status, note, submitted_at, submitted_via, file_id')
        .eq('space_id', spaceId)
        .eq('member_id', userId as string)
        .eq('owner_id', buddyId as string)
        .eq('kind', 'buddy_note')
        .in('status', ['submitted', 'confirmed'])
        .gte('day', since)
        .order('submitted_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      return data ? ({ ...(data as Omit<MissItem, 'member'>), member: null } as MissItem) : null;
    },
  });
}
