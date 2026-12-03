import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PROMPTS, flushEntries, loadDraft, pendingEntries, promptFor, queueEntry, saveDraft } from './journal';

const rpc = vi.fn();
vi.mock('./supabase', () => ({ supabase: () => ({ rpc }) }));
beforeEach(() => {
  window.localStorage.clear();
  rpc.mockReset();
});

const entry = { space_id: 's', day: '2027-03-10', mood: 4 as const, gratitude: 'Fajr', reflection: 'Good', prompt: 'p', share_with_family: false };

describe('the journal (D-04)', () => {
  it('has 30 prompts, one a day in turn', () => {
    expect(PROMPTS).toHaveLength(30);
    expect(promptFor('2027-03-10')).not.toBe(promptFor('2027-03-11'));
    expect(promptFor('2027-03-10', 30)).toBe(promptFor('2027-03-10'));
  });

  it('saves offline, then syncs with the same client id', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'Failed to fetch' } }).mockResolvedValueOnce({ data: 3, error: null });
    queueEntry(entry);
    expect(await flushEntries()).toMatchObject({ sent: 0, offline: true });
    expect(pendingEntries()).toHaveLength(1);
    queueEntry({ ...entry, reflection: 'Better' }); // edited again before syncing: same entry
    expect(pendingEntries()).toHaveLength(1);
    expect(await flushEntries()).toMatchObject({ sent: 1, streak: 3 });
    expect(rpc.mock.calls[0]?.[1].p.client_id).toBe(rpc.mock.calls[1]?.[1].p.client_id);
    expect(rpc.mock.calls[1]?.[1].p.reflection).toBe('Better');
    expect(pendingEntries()).toHaveLength(0);
  });

  it('keeps a draft per day until it is queued', () => {
    saveDraft({ day: '2027-03-10', gratitude: 'Typing…' });
    expect(loadDraft('2027-03-10')?.gratitude).toBe('Typing…');
    expect(loadDraft('2027-03-11')).toBeNull();
    queueEntry(entry);
    expect(loadDraft('2027-03-10')).toBeNull();
  });
});
