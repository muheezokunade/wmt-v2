import { DRAFTS, FOCUS } from './leave';
import { isSharedDevice } from './pass';

/**
 * OFFLINE-5: what she has begun and not sent, so it isn't in the queue: a half-written Close your day, and a Qur'an
 * session not saved yet. Signing out removes both, so she hears of them first. Never what she wrote, only that it's there.
 */
export type Unfinished = { kind: 'draft' | 'reading'; day: string };

const localDay = (at: number) => new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(at));
const DAY_MS = 86_400_000;

export function unfinished(userId: string, now = Date.now()): Unfinished[] {
  const found: Unfinished[] = [];
  try {
    const storage = window.localStorage;
    const draft = (JSON.parse(storage.getItem(DRAFTS) ?? 'null') as Record<string, { day?: string; mood?: unknown; gratitude?: string; reflection?: string }> | null)?.[userId];
    // Opening the screen saves an empty draft. One from before yesterday can't be opened any more. And on a shared phone
    // a draft has always gone at sign-out without asking (JOURNAL-OWNER).
    if (draft?.day && draft.day >= localDay(now - DAY_MS) && (draft.mood || draft.gratitude?.trim() || draft.reflection?.trim()) && !isSharedDevice()) {
      found.push({ kind: 'draft', day: draft.day });
    }
    for (let i = 0; i < storage.length; i += 1) {
      const name = storage.key(i) ?? '';
      if (!name.startsWith(FOCUS) || !name.split(':').includes(userId)) continue;
      const session = (JSON.parse(storage.getItem(name) ?? 'null') as { session?: { startedAt?: number; verses?: unknown[] } } | null)?.session;
      if (session?.startedAt && session.verses?.length) found.push({ kind: 'reading', day: localDay(session.startedAt) });
    }
  } catch {
    // Storage is blocked, or this isn't what it should be: what was found so far still counts.
  }
  return found;
}
