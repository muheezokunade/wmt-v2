import { useQuery } from '@tanstack/react-query';
import type { WhyMissed } from './missed';
import { supabase } from './supabase';
import { formatTimeIn } from './time';

/**
 * OVERDUE-UX (#27, 19 Dec): what is blocking ticking, read from the server by the same rule that refuses
 * the tick (my_overdue_items wraps private.overdue_items for the same Space). Today's card and the notice
 * after a refused tick both come from this, so the screen can never say less than the block.
 */
export type OverdueKind = 'reflection_note' | 'buddy_note' | 'donation' | 'membership_fee';
export type OverdueItem = {
  id: string;
  kind: OverdueKind;
  day: string;
  due_at: string;
  status: string;
  submitted_via: 'app' | 'whatsapp' | null;
  note: string | null;
  amount_kobo: number | null;
  member_first_name: string | null;
  after_trial: boolean | null;
};

export const overdueKey = (spaceId: string, userId: string) => ['my-overdue', spaceId, userId] as const;

export async function fetchOverdue(spaceId: string): Promise<OverdueItem[]> {
  const { data, error } = await supabase().rpc('my_overdue_items', { p_space: spaceId });
  if (error) throw error;
  return (data ?? []) as OverdueItem[];
}

export function useMyOverdue(spaceId: string, userId: string | null) {
  return useQuery({
    queryKey: overdueKey(spaceId, userId ?? ''),
    enabled: Boolean(userId),
    queryFn: () => fetchOverdue(spaceId),
    // A missing RPC (a database behind the app) mustn't hold Today up: the old reading takes over.
    retry: false,
  });
}

/** "Thu 17 Dec": the missed day itself (a plain date, so no time zone moves it). */
export function dayLabel(day: string): string {
  return new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`));
}

/** "Fri 18 Dec" on the member's own calendar. */
const dateIn = (at: Date, timeZone: string) => new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone }).format(at);

/** "9:00am Fri 18 Dec": when it fell due, on the member's own clock. */
export function dueLabel(dueAt: string, timeZone: string): string {
  const at = new Date(dueAt);
  return `${formatTimeIn(at, timeZone)} ${dateIn(at, timeZone)}`;
}

/** "your voice note for Thu 17 Dec": the item named in a sentence. */
export function overdueName(i: OverdueItem): string {
  switch (i.kind) {
    case 'membership_fee':
      return 'your membership fee';
    case 'donation':
      return `your donation proof for ${dayLabel(i.day)}`;
    case 'buddy_note':
      return `your voice note to ${i.member_first_name ?? 'your buddy'} for ${dayLabel(i.day)}`;
    default:
      return `your voice note for ${dayLabel(i.day)}`;
  }
}

const capital = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

export type OverdueCard = { text: string; action: { label: string; to: string } | null };

/**
 * The card at the top of Today while ticking is blocked: what is overdue, since when, and the one way back.
 * `why` is why yesterday was missed (WHY-MISSED), said with the voice note for that day.
 * With payments switched off the fee can't be paid in the app, so it says so instead of a button that does nothing.
 */
export function overdueCard(items: OverdueItem[], timeZone: string, paymentsOn: boolean, why?: WhyMissed | null): OverdueCard | null {
  const item = items[0];
  if (!item) return null;
  const more = items.length > 1 ? ` (and ${items.length - 1} more)` : '';
  const to = `/today/item/${item.id}`;
  if (item.kind === 'membership_fee') {
    const ended = `Membership fee: your grace ended on ${dateIn(new Date(item.due_at), timeZone)}.`;
    if (!paymentsOn) {
      return { text: `${ended} Ticking is paused, and payments aren't switched on in the app yet, so it can't be paid here. Ask your group's admin.${more}`, action: null };
    }
    return {
      text: `${ended} Ticking is paused until it's ${item.after_trial ? 'paid' : 'renewed'}.${more}`,
      action: { label: item.after_trial ? 'Pay membership' : 'Renew membership', to: '/you/membership' },
    };
  }
  const name = capital(overdueName(item));
  const due = `due ${dueLabel(item.due_at, timeZone)}`;
  if (item.note) {
    return { text: `${name}, ${due}: an admin asked you to send it again: ${item.note}${more}`, action: { label: item.kind === 'donation' ? 'Donate' : 'Record again', to } };
  }
  return {
    text: `${name}, ${due}. ${item.kind === 'reflection_note' && why?.day === item.day ? `${why.text} ` : ''}Ticking is paused until it's done.${more}`,
    action: { label: item.kind === 'donation' ? 'Donate' : 'Record voice note', to },
  };
}

/** The notice after a tick that has to wait (OFFLINE-REFUSED: it's kept, and sent once ticking opens): it names why. */
export function blockedNotice(items: OverdueItem[]): string {
  const item = items[0];
  const wait = 'A tick is waiting.';
  if (!item) return `${wait} Do what's overdue, or renew your membership, before ticking closes, and it will count.`;
  const todo = item.kind === 'membership_fee' ? `${item.after_trial ? 'Pay for' : 'Renew'} your membership` : `${item.kind === 'donation' ? 'Upload' : 'Do'} ${overdueName(item)}`;
  return `${wait} ${todo} before ticking closes, and it will count.`;
}
