import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PROMPTS, flushEntries, loadDraft, pendingEntries, promptFor, queueEntry, saveDraft } from './journal';

const rpc = vi.fn();
vi.mock('./supabase', () => ({ supabase: () => ({ rpc }) }));
beforeEach(() => {
  window.localStorage.clear();
  rpc.mockReset();
});

const entry = { space_id: 's', day: '2027-03-10', mood: 4 as const, gratitude: 'Fajr', reflection: 'Good', prompt: 'p', share_with: [] };

describe('the journal (D-04)', () => {
  it('has 30 prompts, one a day in turn', () => {
    expect(PROMPTS).toHaveLength(30);
    expect(promptFor('2027-03-10')).not.toBe(promptFor('2027-03-11'));
    expect(promptFor('2027-03-10', 30)).toBe(promptFor('2027-03-10'));
  });

  it('saves offline, then syncs with the same client id', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'Failed to fetch' } }).mockResolvedValueOnce({ data: 3, error: null });
    queueEntry('me', entry);
    expect(await flushEntries('me')).toMatchObject({ sent: 0, offline: true });
    expect(pendingEntries('me')).toHaveLength(1);
    queueEntry('me', { ...entry, reflection: 'Better' }); // edited again before syncing: same entry
    expect(pendingEntries('me')).toHaveLength(1);
    expect(await flushEntries('me')).toMatchObject({ sent: 1, streak: 3 });
    expect(rpc.mock.calls[0]?.[1].p.client_id).toBe(rpc.mock.calls[1]?.[1].p.client_id);
    expect(rpc.mock.calls[1]?.[1].p.reflection).toBe('Better');
    expect(pendingEntries('me')).toHaveLength(0);
  });

  it('keeps a draft per day until it is queued', () => {
    saveDraft('me', { day: '2027-03-10', gratitude: 'Typing…' });
    expect(loadDraft('me', '2027-03-10')?.gratitude).toBe('Typing…');
    expect(loadDraft('me', '2027-03-11')).toBeNull();
    queueEntry('me', entry);
    expect(loadDraft('me', '2027-03-10')).toBeNull();
  });
});

describe('sharing (D-18)', () => {
  it('names who an entry was shared with, and reads old drafts', async () => {
    const j = await import('./journal');
    expect(j.sharedLine([])).toBe('');
    expect(j.sharedLine(['buddy'])).toBe('your buddy');
    expect(j.sharedLine(['mentor', 'family'])).toBe('your family and mentor');
    expect(j.sharedLine(['family', 'buddy', 'mentor'])).toBe('your family, buddy and mentor');
    expect(j.draftShare({ share_with_family: true })).toEqual(['family']);
    expect(j.draftShare({ share_with: ['buddy'] })).toEqual(['buddy']);
    expect(j.draftShare({})).toEqual([]);
  });
});
