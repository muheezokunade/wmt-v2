import type { JournalEntry } from '../journal';
import { clearDraft, type FlushedEntries } from '../journalQueue';
import { openOffline } from './index';
import type { EntrySend, Outcome, StoreEvent } from './types';

/** `inMemory`: not sent, and not on the phone either. It goes when the app closes, so the member has to know. */
export type ClosedDay = Pick<FlushedEntries, 'streak' | 'offline' | 'refused' | 'refusedReason'> & { inMemory: boolean };

/**
 * Close your day, with the store in place of the journal queue: keeps the entry, tries to send it, and says what came
 * of it. `shared`: a phone that isn't the member's own never gets their words, only this open app has them.
 */
export async function closeDay(userId: string, entry: Omit<JournalEntry, 'client_id'>, shared: boolean): Promise<ClosedDay> {
  const { store, sender } = await openOffline(userId);
  // Anything may send it, also the flush that runs when the connection comes back. So the answer is heard, not returned.
  const heard: Array<{ send: EntrySend; outcome: Outcome }> = [];
  const stop = store.subscribe((event: StoreEvent) => {
    if (event.type === 'sent' && event.send.kind === 'entry') heard.push({ send: event.send, outcome: { status: 'sent', answer: event.answer } });
    if (event.type === 'refused' && event.refused.send.kind === 'entry') heard.push({ send: event.refused.send, outcome: { status: 'refused', reason: event.refused.reason } });
  });
  try {
    const { send, kept } = await store.addEntry(entry, { keep: shared ? 'memory' : 'phone' });
    const asked = kept.on === 'memory' && kept.why === 'asked';
    // The draft stays only while it may be the one copy that outlives this page.
    if (kept.on === 'phone' || asked) clearDraft(userId);
    await sender.flush();
    const outcome = heard.filter((h) => h.send.id === send.id && h.send.madeAt === send.madeAt).at(-1)?.outcome;
    if (outcome?.status === 'refused') return { streak: null, offline: false, refused: 1, refusedReason: outcome.reason, inMemory: false };
    if (outcome?.status === 'sent') {
      clearDraft(userId);
      return { streak: typeof outcome.answer === 'number' ? outcome.answer : null, offline: false, refused: 0, inMemory: false };
    }
    return { streak: null, offline: true, refused: 0, inMemory: kept.on === 'memory' };
  } finally {
    stop();
  }
}
