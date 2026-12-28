import { dayKey } from './dayKey';
import { pronouns, type Gender } from './pronouns';
import { useQuery } from '@tanstack/react-query';
import { dayLabel } from './overdue';
import { peopleOrNone } from './people';
import { supabase } from './supabase';
import { formatTimeIn } from './time';
import { wentWrong } from './wentWrong';

/** Missed-day items (D-05, 07 C5): what a missed day asks of the member and of their buddy. */
export type MissKind = 'reflection_note' | 'buddy_note' | 'donation';
export type MissStatus = 'open' | 'submitted' | 'confirmed' | 'bailed_out' | 'void';
export type MissItem = {
  id: string;
  space_id: string;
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
  /** D-05c: recorded in the app, or said to be sent in the WhatsApp group. Either way it counts from then, and an admin checks it. */
  submitted_via?: 'app' | 'whatsapp' | null;
  /** What was sent for it. Whether you may play it is the file's own rule. */
  file_id?: string | null;
  /** A pardon for that day is being decided: what I owe for it doesn't block ticking meanwhile (Muheez, 16 Dec). */
  held?: boolean;
  /** The member whose day was missed (for a buddy note): first name and Brother/Sister. */
  member: { first_name: string | null; gender: 'brother' | 'sister' | null } | null;
};

export const BAIL_COST: Record<MissKind, number | null> = { reflection_note: 100, donation: 50, buddy_note: null };

const COLUMNS = 'id, space_id, owner_id, member_id, day, kind, due_at, min_seconds, amount_kobo, status, note, submitted_at, submitted_via, file_id';

async function withMembers(rows: Array<Omit<MissItem, 'member'>>): Promise<MissItem[]> {
  const byId = await peopleOrNone(rows.map((r) => r.member_id));
  return rows.map((r) => {
    const p = byId.get(r.member_id);
    return { ...r, member: p ? { first_name: p.first_name, gender: p.gender } : null };
  });
}

/** D-05c: sent on WhatsApp and not checked yet. Ticking goes on meanwhile (Muheez, 23 Dec; private.overdue_items). */
export const awaitsCheck = (i: Pick<MissItem, 'status' | 'submitted_via'>) => i.status === 'submitted' && i.submitted_via === 'whatsapp';

/**
 * Marks what is held by an open pardon request, the way private.overdue_items judges it. If that can't be
 * read, the items still show, as not held: the server decides whether a tick counts.
 */
async function withHolds(items: MissItem[]): Promise<MissItem[]> {
  const mine = items.filter((i) => (i.status === 'open' || awaitsCheck(i)) && i.owner_id === i.member_id);
  const first = mine[0];
  if (!first) return items;
  try {
    const { data, error } = await supabase().from('pardon_requests').select('space_id, day').eq('member_id', first.owner_id).eq('status', 'open')
      .in('day', [...new Set(mine.map((i) => i.day))]);
    if (error) return items;
    const open = new Set(((data ?? []) as Array<{ space_id: string; day: string }>).map((r) => `${r.space_id} ${r.day}`));
    return items.map((i) => ({ ...i, held: mine.includes(i) && open.has(`${i.space_id} ${i.day}`) }));
  } catch {
    return items;
  }
}

export const missItemsKey = (spaceId: string, userId: string) => ['miss-items', spaceId, userId] as const;

/** What I owe that isn't done yet: open, or sent and waiting for an admin. Soonest first. */
export function useMyMissItems(spaceId: string, userId: string | null, enabled = true) {
  return useQuery({
    queryKey: missItemsKey(spaceId, userId ?? 'none'),
    enabled: Boolean(userId) && enabled,
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase()
        .from('miss_items')
        .select(COLUMNS)
        .eq('space_id', spaceId)
        .eq('owner_id', userId as string)
        .in('status', ['open', 'submitted'])
        .order('due_at');
      if (error) throw error;
      return withHolds(await withMembers((data ?? []) as Array<Omit<MissItem, 'member'>>));
    },
  });
}

export function useMissItem(id: string | undefined) {
  return useQuery({
    queryKey: ['miss-item', id ?? 'none'],
    enabled: Boolean(id),
    queryFn: async () => {
      const { data, error } = await supabase().from('miss_items').select(COLUMNS).eq('id', id as string).maybeSingle();
      if (error) throw error;
      if (!data) return null;
      const [item] = await withHolds(await withMembers([data as Omit<MissItem, 'member'>]));
      return item ?? null;
    },
  });
}

// NOTES-ON-WHATSAPP: the switch is in ./missNotes (its own file, so overdue.ts can read it without an import cycle).
import { noteVerb } from './missNotes';
export { RECORD_MISS_NOTES, noteVerb } from './missNotes';

/** Whether this Space lets members send their notes in the WhatsApp group (space_settings.miss_notes_whatsapp). */
export function useWhatsappNotes(spaceId: string | undefined) {
  return useQuery({
    queryKey: ['miss-notes-whatsapp', spaceId ?? 'none'],
    enabled: Boolean(spaceId),
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase().from('space_settings').select('miss_notes_whatsapp').eq('space_id', spaceId as string).single();
      if (error) throw error;
      return Boolean((data as { miss_notes_whatsapp: boolean }).miss_notes_whatsapp);
    },
  });
}

async function rpc(name: string, args: Record<string, unknown>) {
  const { data, error } = await supabase().rpc(name, args);
  if (error) throw new Error(error.message);
  return data as unknown;
}
export const submitMissItem = (itemId: string, fileId: string) => rpc('submit_miss_item', { p_item: itemId, p_file: fileId });
export const submitMissItemWhatsapp = (itemId: string) => rpc('submit_miss_item_whatsapp', { p_item: itemId });
export const bailOutMissItem = (itemId: string) => rpc('bail_out_miss_item', { p_item: itemId }) as Promise<number>;

const FAILURES: Record<string, string> = {
  too_short: 'That recording is too short. Record the full length and send it again.',
  wrong_file: "That file can't be used for this. Try again.",
  file_already_used: 'That file was already sent for another missed day. Please send a new one.',
  whatsapp_off: 'Sending on WhatsApp is turned off here now. Record your voice note in the app.',
  not_open: 'This has already been dealt with.',
  not_enough_coins: "You don't have enough coins for that bail-out.",
  no_bail_out: "A buddy note can't be bailed out.",
  not_allowed: "This isn't yours to send.",
};
export function missMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error ?? '');
  const key = Object.keys(FAILURES).find((k) => message.includes(k));
  return key ? (FAILURES[key] ?? '') : wentWrong(error);
}

export const naira = (kobo: number) => `₦${(kobo / 100).toLocaleString('en-GB')}`;

/** "9:00am today", "9:00am tomorrow", "11:00pm Sat 13 Mar": the deadline on the member's own clock, always with its day (M-27). */
export function dueText(dueAt: string, timeZone: string, now = Date.now()): string {
  const at = new Date(dueAt);
  const clock = formatTimeIn(at, timeZone);
  const day = (ms: number) => new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'short', day: 'numeric', month: 'short' }).format(ms);
  const due = day(at.getTime());
  return `${clock} ${due === day(now) ? 'today' : due === day(now + 86_400_000) ? 'tomorrow' : due}`;
}

/** "yesterday", or "on Mon 8 Mar" when the missed day is further back. DAY-ONE: "today" from the close until midnight. */
function missedWhen(day: string, timeZone: string, now: number): string {
  const today = Date.parse(dayKey(now, timeZone));
  const at = Date.parse(day);
  if (at >= today) return 'today';
  if (at >= today - 86_400_000) return 'yesterday';
  return `on ${new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }).format(at).replace(',', '')}`;
}

const pronoun = (g: Gender) => pronouns(g).object;

/**
 * The one-card line for the most pressing item (07 C2: blocked ticking first, then a missed-day
 * item due). Overdue items come first because they stop ticking, unless a pardon is being decided.
 * `see` is my own missed day, for the page that shows all of it (MISSED-DAY-PAGE); a note to my buddy has none.
 */
export function missCard(items: MissItem[], timeZone: string, now = Date.now()): { text: string; label: string; to: string; blocked: boolean; see?: string | undefined; dueLine?: string } | null {
  const open = items.filter((i) => i.status === 'open').sort((a, b) => Date.parse(a.due_at) - Date.parse(b.due_at));
  const item = open.find((i) => Date.parse(i.due_at) <= now && !i.held) ?? open.find((i) => !i.held) ?? open[0];
  if (!item) return null;
  const card = missWords(item, timeZone, now);
  // COME-BACK: the deadline by itself, for the line under the card's buttons (only while it isn't overdue or held).
  const overdue = Date.parse(item.due_at) <= now && !item.held;
  const what = item.kind === 'donation' ? 'Your donation proof is' : item.kind === 'buddy_note' ? `Your voice note to ${item.member?.first_name ?? 'your buddy'} is` : 'Your voice note is';
  const dueLine = !overdue && !item.held && !item.note ? `${what} due by ${dueText(item.due_at, timeZone, now)}.` : undefined;
  const withDue = dueLine ? { ...card, dueLine } : card;
  return item.member_id === item.owner_id ? { ...withDue, see: item.day } : withDue;
}

function missWords(item: MissItem, timeZone: string, now: number): { text: string; label: string; to: string; blocked: boolean } {
  const verb = noteVerb();
  const overdue = Date.parse(item.due_at) <= now && !item.held;
  const due = dueText(item.due_at, timeZone, now);
  const to = `/today/item/${item.id}`;
  const name = item.member?.first_name ?? 'Your buddy';
  if (item.held) {
    return { text: 'Your pardon is being decided. You can keep ticking until then.', label: item.kind === 'donation' ? 'Upload proof' : `${verb} voice note`, to, blocked: false };
  }
  if (item.note) {
    return { text: `An admin asked you to send it again: ${item.note}`, label: item.kind === 'donation' ? 'Upload proof' : `${verb} again`, to, blocked: overdue };
  }
  if (item.kind === 'donation') {
    return overdue
      ? { text: `Your donation proof for ${dayLabel(item.day)} is overdue. Upload it to tick again.`, label: 'Upload proof', to, blocked: true }
      : { text: `Give ${naira(item.amount_kobo ?? 0)} to a charity and upload the proof by ${due}.`, label: 'Upload proof', to, blocked: false };
  }
  if (item.kind === 'buddy_note') {
    return overdue
      ? { text: `Your voice note to ${name} for ${dayLabel(item.day)} is overdue. Send it to tick again.`, label: `${verb} voice note`, to, blocked: true }
      : { text: `${name} missed ${missedWhen(item.day, timeZone, now)}. Send ${pronoun(item.member?.gender)} a voice note by ${due}.`, label: `${verb} voice note`, to, blocked: false };
  }
  return overdue
    ? { text: `Your voice note for ${dayLabel(item.day)} is overdue. ${verb} it to tick again.`, label: `${verb} voice note`, to, blocked: true }
    : { text: `You missed ${missedWhen(item.day, timeZone, now)}. ${verb} your voice note by ${due}.`, label: `${verb} voice note`, to, blocked: false };
}

/** Photos are resized in the browser to 1,600 px before upload (01 Engineering Design 9). */
export async function shrinkImage(file: File, max = 1600): Promise<Blob> {
  if (!file.type.startsWith('image/') || typeof createImageBitmap !== 'function') return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size < 2 * 1024 * 1024) return file;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    return blob ?? file;
  } catch {
    return file;
  }
}

/**
 * M-27 (UX audit): when something is due, always with its day, and how long is left, so "2:06am" can't be read as
 * tonight or in three days. "today, 9:00am" + "in 8h 40m"; "Thu 24 Dec, 11:00pm" + "2 days left"; past it, no left.
 */
export function dueWhen(dueAt: string, timeZone: string, now = Date.now()): { when: string; left: string | null } {
  const at = new Date(dueAt);
  const dayOf = (t: Date) => dayKey(t, timeZone);
  const day = dayOf(at);
  const today = dayOf(new Date(now));
  const tomorrow = dayOf(new Date(now + 86_400_000));
  const date = day === today ? 'today' : day === tomorrow ? 'tomorrow'
    : new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'short', day: 'numeric', month: 'short' }).format(at);
  const ms = at.getTime() - now;
  let left: string | null = null;
  if (ms > 0) {
    if (ms < 86_400_000) {
      const h = Math.floor(ms / 3_600_000);
      const m = Math.floor((ms % 3_600_000) / 60_000);
      left = `in ${h ? `${h}h ` : ''}${m}m`;
    } else {
      const days = Math.floor(ms / 86_400_000);
      left = `${days} ${days === 1 ? 'day' : 'days'} left`;
    }
  }
  return { when: `${date}, ${formatTimeIn(at, timeZone)}`, left };
}
