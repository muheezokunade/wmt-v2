import { useQuery } from '@tanstack/react-query';
import { supabase } from './supabase';
import { familyTitle } from './families';
import { dueText, type MissItem } from './missed';
import type { MyDay } from './today';

/**
 * MY-BUDDY (Reviewer, #27, 20 Dec): who the member's primary buddy is, on Today and You.
 * Only a kind='buddy' pair counts; support pairs never show here (my_day's `buddy` flag and
 * buddyOf() both read kind='buddy' only).
 */
export const NO_BUDDY = "You don't have a buddy yet. An admin will pair you soon.";

export type Buddy = { userId: string; firstName: string; familyName: string; pct: number | null };

/** The primary buddy from my_day's family, or null when there's no family or no buddy yet. */
export function myBuddy(family: MyDay['family'] | null | undefined): Buddy | null {
  if (!family) return null;
  const m = family.members.find((x) => x.buddy && !x.me);
  if (!m) return null;
  return { userId: m.user_id, firstName: m.first_name?.trim() || 'Your buddy', familyName: familyTitle(family.name), pct: m.pct };
}

/** "Aisha · Falah family": the You row's line. */
export const buddyLine = (firstName: string, familyName: string) => `${firstName} · ${familyTitle(familyName)}`;

/** "90% done today", or a plain line when the buddy's day can't be shown (no actions, or they haven't agreed to share). */
export const buddyProgress = (pct: number | null) => (pct === null ? 'No progress to show today' : `${pct}% done today`);

/** 21 Dec (a member): the buddy's % big on the right, coloured, readable at a glance: red means reach out. */
export function buddyTone(pct: number | null): 'low' | 'mid' | 'good' | 'none' {
  if (pct === null) return 'none';
  return pct >= 80 ? 'good' : pct >= 50 ? 'mid' : 'low';
}

/** The voice note I owe my buddy for a day they missed. Only their buddy is told: the database shows it to nobody else in the family. */
export const owedNote = (items: MissItem[], buddyId: string | null | undefined): MissItem | null =>
  items.filter((i) => i.kind === 'buddy_note' && i.status === 'open' && i.member_id === buddyId)
    .sort((a, b) => Date.parse(a.due_at) - Date.parse(b.due_at))[0] ?? null;

export type BuddyAction = { text: string; label: string; to: string };

/**
 * The buddy action due now: a voice note I owe them first (overdue, then due), then a note they
 * sent me to listen to, else "Check on them" in the family.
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
        : `${buddy.firstName} missed yesterday. Send a voice note by ${dueText(note.due_at, timeZone, now)}.`,
      label: 'Record voice note',
      to: `/today/item/${note.id}`,
    };
  }
  if (forMe) {
    return { text: `${buddy.firstName} sent you a voice note.`, label: 'Listen', to: `/today/item/${forMe.id}` };
  }
  return { text: 'See how their day is going.', label: 'Check on them', to: '/community/family' };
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
