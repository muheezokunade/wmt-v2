import { useQuery } from '@tanstack/react-query';
import { pendingEntries } from './journalQueue';
import { peopleOrNone } from './people';
import { supabase } from './supabase';
import { taskWhen } from './today';

/**
 * Close your day (D-04, 07 C4). Entries go to a queue in the browser first, so closing the day
 * works offline and syncs later (a client id makes a retried save safe; the database takes days
 * up to 14 back). The draft is kept per day too, so a refresh doesn't lose what was typed. Both are in
 * journalQueue.ts, each with its owner.
 */
export type Mood = 1 | 2 | 3 | 4 | 5;
export const MOODS: Array<{ value: Mood; label: string }> = [
  { value: 1, label: 'Hard' },
  { value: 2, label: 'Low' },
  { value: 3, label: 'Okay' },
  { value: 4, label: 'Good' },
  { value: 5, label: 'Great' },
];

export type JournalEntry = {
  space_id: string;
  day: string;
  client_id: string;
  mood: Mood | null;
  gratitude: string;
  reflection: string;
  voice_file_id?: string | null;
  prompt: string;
  /** D-18 (Dec-40): any of family, buddy, mentor; empty is private. */
  share_with: ShareTarget[];
  /** Older drafts and queued entries (before D-18) said only this; the database still reads it. */
  share_with_family?: boolean;
};

export type ShareTarget = 'family' | 'buddy' | 'mentor';
export const SHARE_TARGETS: ShareTarget[] = ['family', 'buddy', 'mentor'];

/** "your family and buddy", "your mentor"; empty for private. */
export function sharedLine(share: ShareTarget[]): string {
  const names = SHARE_TARGETS.filter((t) => share.includes(t));
  if (!names.length) return '';
  const words = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return `your ${words}`;
}

/** The share targets of a draft, old or new. */
export function draftShare(draft: Partial<JournalEntry>): ShareTarget[] {
  if (Array.isArray(draft.share_with)) return draft.share_with.filter((t) => SHARE_TARGETS.includes(t));
  return draft.share_with_family ? ['family'] : [];
}

/** The 30 muhasabah prompts, from the 03 Copy Deck ("rotate; 30 to start"). */
export const PROMPTS = [
  'What did today reveal about the state of my heart?',
  'Where did I feel closest to Allaah today?',
  'What did I delay today, and why?',
  'Who did I make easier for today?',
  'What would I do differently if I lived today again?',
  "What did I say today that I wish I hadn't?",
  'Which prayer did I pray best today? What helped?',
  'What am I worried about that I can hand over to Allaah tonight?',
  'What small win today deserves a quiet alhamdulillah?',
  'Where did my time go today?',
  'Did my actions today match the goals I set this month?',
  "Who should I make du'a for tonight?",
  'What did I learn today?',
  'When did I feel lazy today, and what was underneath it?',
  'Did I keep a promise today? Which one did I break?',
  "What did I consume today that didn't help me?",
  'What would make tomorrow 10% better?',
  'How did I treat the people at home today?',
  'What is one sin I want to leave this week?',
  'What sunnah could I revive tomorrow?',
  'What did I do today only for Allaah?',
  'What drained me today, and what refilled me?',
  'Who helped me today, and have I thanked them?',
  'What am I proud of today, honestly?',
  'What did I avoid today that I need to face?',
  'How did I use my phone today?',
  'Where did I show patience today?',
  'What did my body need today, and did I give it?',
  'What would my buddy say about my day?',
  'If today were my last, what would I want written about it?',
] as const;

/** Today's prompt: one a day in turn; "Another prompt" moves along. */
export function promptFor(day: string, offset = 0): string {
  const n = Math.floor(Date.parse(`${day}T00:00:00Z`) / 86_400_000) + offset;
  return PROMPTS[((n % PROMPTS.length) + PROMPTS.length) % PROMPTS.length] ?? PROMPTS[0];
}

export { flushEntries, loadDraft, pendingEntries, queueEntry, saveDraft } from './journalQueue';

export type Tomorrow = { title: string; anchor: string; at_time: string | null; must: boolean };
export function useTomorrowActions(spaceId: string, enabled: boolean) {
  return useQuery({
    queryKey: ['tomorrow-actions', spaceId],
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase().rpc('tomorrow_actions', { p_space: spaceId });
      if (error) throw error;
      return (data ?? []) as Tomorrow[];
    },
  });
}

/** Has the member closed this day already (from the server or the queue)? */
export function useClosedToday(spaceId: string, userId: string | null, day: string | null, enabled = true) {
  return useQuery({
    queryKey: ['journal-closed', spaceId, userId, day],
    enabled: Boolean(userId && day) && enabled,
    queryFn: async () => {
      if (pendingEntries(userId as string).some((e) => e.space_id === spaceId && e.day === day)) return true;
      const { count, error } = await supabase()
        .from('journal_entries')
        .select('id', { count: 'exact', head: true })
        .eq('space_id', spaceId)
        .eq('user_id', userId as string)
        .eq('day', day as string);
      if (error) throw error;
      return (count ?? 0) > 0;
    },
  });
}

// History (D-18): the member's past entries, by month, where they were written. -----------------

export type PastEntry = {
  id: string;
  day: string;
  mood: Mood | null;
  gratitude: string | null;
  reflection: string | null;
  voice_file_id: string | null;
  prompt: string | null;
  share_with: ShareTarget[];
  voice: { duration_seconds: number | null } | null;
  /** MG-01: images moved from the old app's journal (v2 itself adds none). */
  image_file_ids?: string[];
};

export const pastEntriesKey = (spaceId: string, userId: string, month: string) => ['journal-history', spaceId, userId, month] as const;

/** The month's entries, newest first. Only the member's own (others' shared entries are filtered out). */
export function usePastEntries(spaceId: string, userId: string | null, month: string) {
  return useQuery({
    queryKey: pastEntriesKey(spaceId, userId ?? 'none', month),
    enabled: Boolean(userId),
    queryFn: async () => {
      const start = `${month.slice(0, 7)}-01`;
      const next = new Date(`${start}T00:00:00Z`);
      next.setUTCMonth(next.getUTCMonth() + 1);
      const { data, error } = await supabase()
        .from('journal_entries')
        .select('id, day, mood, gratitude, reflection, voice_file_id, prompt, share_with, image_file_ids, voice:voice_file_id(duration_seconds)')
        .eq('space_id', spaceId)
        .eq('user_id', userId as string)
        .gte('day', start)
        .lt('day', next.toISOString().slice(0, 10))
        .order('day', { ascending: false });
      if (error) throw error;
      return (data ?? []) as unknown as PastEntry[];
    },
  });
}

/** SHARED-WITH-YOU: an entry someone chose to share with this member. The database decides who may read it (D-18). */
export type SharedEntry = PastEntry & { user_id: string; first_name: string | null };
/** Recent ones only: what was shared before there was a page to read it on doesn't suddenly appear. */
export const SHARED_DAYS = 14;
export const sharedWithMeKey = (spaceId: string, userId: string) => ['journal-shared-with-me', spaceId, userId] as const;

/** Entries the member's family, buddy or mentee shared with them, newest first. */
export function useSharedWithMe(spaceId: string, userId: string | null) {
  return useQuery({
    queryKey: sharedWithMeKey(spaceId, userId ?? 'none'),
    enabled: Boolean(userId),
    queryFn: async (): Promise<SharedEntry[]> => {
      const since = new Date(Date.now() - SHARED_DAYS * 86_400_000).toISOString().slice(0, 10);
      const { data, error } = await supabase()
        .from('journal_entries')
        .select('id, user_id, day, mood, gratitude, reflection, voice_file_id, prompt, share_with, image_file_ids, voice:voice_file_id(duration_seconds)')
        .eq('space_id', spaceId)
        .neq('user_id', userId as string)
        .gte('day', since)
        .order('day', { ascending: false })
        .limit(100);
      if (error) throw error;
      const rows = (data ?? []) as unknown as Array<Omit<SharedEntry, 'first_name'>>;
      const people = await peopleOrNone(rows.map((r) => r.user_id));
      return rows.map((r) => ({ ...r, first_name: people.get(r.user_id)?.first_name ?? null }));
    },
  });
}

/** "Halimah", "Halimah and Yusuf", "Halimah, Yusuf and 2 others": who shared, newest first. */
export function sharedBy(entries: SharedEntry[]): string {
  const names = [...new Map(entries.map((e) => [e.user_id, e.first_name ?? 'A member'])).values()];
  if (names.length <= 2) return names.join(' and ');
  const more = names.length - 2;
  return `${names[0]}, ${names[1]} and ${more} other${more === 1 ? '' : 's'}`;
}

/** Who else can read an entry shared with the reader, so they know whether to mention it in the family chat. */
export function alsoSharedWith(share: ShareTarget[]): string {
  if (share.includes('family')) return 'Shared with the whole family';
  return share.length > 1 ? 'Shared with their buddy and mentor only' : 'Shared only with you';
}

export function useGratitudeStreak(spaceId: string, userId: string | null) {
  return useQuery({
    queryKey: ['gratitude-streak', spaceId, userId],
    enabled: Boolean(userId),
    queryFn: async () => {
      const { data, error } = await supabase().rpc('my_gratitude_streak', { p_space: spaceId });
      if (error) throw error;
      return (data as number | null) ?? 0;
    },
  });
}

/** The member's active support-plan mentor, if any (D-06): the third share target. */
export function useHasMentor(spaceId: string, userId: string | null) {
  return useQuery({
    queryKey: ['has-mentor', spaceId, userId],
    enabled: Boolean(userId),
    queryFn: async () => {
      const { count, error } = await supabase()
        .from('support_plans')
        .select('id', { count: 'exact', head: true })
        .eq('space_id', spaceId)
        .eq('user_id', userId as string)
        .not('mentor_id', 'is', null)
        .is('ended_on', null);
      if (error) throw error;
      return (count ?? 0) > 0;
    },
  });
}

/**
 * QA-1c (#27, 19 Dec): "Tomorrow starts with" said "Fajr / Fajr / Fajr / Read 2 pages of Qur'an / Dhuhr / Dhuhr".
 * Each time shows once, then its actions; the prayer that gives the time its name shows as "Salah".
 * The first 3 actions, as before.
 */
export function tomorrowGroups(list: Tomorrow[]): Array<{ when: string; actions: Array<{ title: string; must: boolean }> }> {
  const groups = new Map<string, Array<{ title: string; must: boolean }>>();
  for (const t of list.slice(0, 3)) {
    const when = taskWhen({ anchor: t.anchor as never, at_time: t.at_time?.slice(0, 5) ?? null });
    const title = t.title.trim().toLowerCase() === when.toLowerCase() ? 'Salah' : t.title;
    const actions = groups.get(when) ?? [];
    if (title === 'Salah') actions.unshift({ title, must: t.must });
    else actions.push({ title, must: t.must });
    groups.set(when, actions);
  }
  return [...groups].map(([when, actions]) => ({ when, actions }));
}
