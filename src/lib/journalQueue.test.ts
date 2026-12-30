import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LAST_TRY_MS, clearDraft, flushEntries, loadDraft, pendingEntries, queueEntry, saveDraft, sendBeforeLeaving } from './journalQueue';
import { queueTick } from './ticks';

// JOURNAL-OWNER (#27, 22 Dec): on a phone two members share, one's words are never shown to the other or sent as theirs.
const rpc = vi.fn();
vi.mock('./supabase', () => ({ supabase: () => ({ rpc }) }));

const DAY = '2027-03-10';
const entry = (reflection: string) => ({ space_id: 's', day: DAY, mood: 4 as const, gratitude: '', reflection, prompt: 'p', share_with: [] });
const signedIn = (id: string | null) =>
  id ? window.localStorage.setItem('wmt-auth', JSON.stringify({ refresh_token: 'r', user: { id } })) : window.localStorage.removeItem('wmt-auth');
const sent = () => rpc.mock.calls.map(([, args]) => (args as { p: { reflection: string } }).p.reflection);
const raw = (key: string) => JSON.parse(window.localStorage.getItem(key) ?? 'null') as unknown;
const QUEUE = 'wmt.pending-journal.v1';
const OLD_DRAFT = 'wmt.journal-draft.v1';

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  rpc.mockReset().mockResolvedValue({ data: 1, error: null });
});

describe('two members of one group on one phone', () => {
  it('each sees only their own draft, and one typing doesn’t overwrite the other’s', () => {
    saveDraft('amina', { day: DAY, reflection: 'Amina’s' });
    expect(loadDraft('maryam', DAY)).toBeNull();
    saveDraft('maryam', { day: DAY, reflection: 'Maryam’s' });
    expect(loadDraft('amina', DAY)?.reflection).toBe('Amina’s');
    clearDraft('amina');
    expect(loadDraft('amina', DAY)).toBeNull();
    expect(loadDraft('maryam', DAY)?.reflection).toBe('Maryam’s');
  });

  it('each has their own entry for the same group and day, and only the signed-in member’s is sent', async () => {
    queueEntry('amina', entry('Amina’s'));
    queueEntry('maryam', entry('Maryam’s'));
    expect(pendingEntries('amina')).toHaveLength(1);
    expect(pendingEntries('maryam')).toHaveLength(1);
    signedIn('maryam');
    expect(await flushEntries('maryam')).toMatchObject({ sent: 1, offline: false });
    expect(sent()).toEqual(['Maryam’s']);
    expect(pendingEntries('amina')).toHaveLength(1);
    signedIn('amina');
    await flushEntries('amina');
    expect(sent()).toEqual(['Maryam’s', 'Amina’s']);
    expect(raw(QUEUE)).toBeNull();
  });

  it('keeps the id on the phone', async () => {
    queueEntry('amina', entry('Amina’s'));
    await flushEntries('amina');
    expect(rpc.mock.calls[0]?.[1].p).not.toHaveProperty('user_id');
  });

  it('stops when someone else has signed in meanwhile, and keeps what’s left', async () => {
    queueEntry('amina', entry('First'));
    queueEntry('amina', { ...entry('Second'), day: '2027-03-09' });
    signedIn('amina');
    rpc.mockImplementationOnce(async () => { signedIn('maryam'); return { data: 1, error: null }; });
    expect(await flushEntries('amina')).toMatchObject({ sent: 1, offline: true });
    expect(sent()).toEqual(['First']);
    expect(pendingEntries('amina').map((e) => e.reflection)).toEqual(['Second']);
  });

  it('drops days gone by when someone types, whoever wrote them', () => {
    saveDraft('amina', { day: '2027-03-08', reflection: 'Old' });
    saveDraft('maryam', { day: DAY, reflection: '' });
    expect(JSON.stringify(raw('wmt.journal-drafts.v2'))).not.toContain('Old');
  });
});

describe('sending', () => {
  it('sends an entry once, even when the app opens and a day closes together', async () => {
    queueEntry('amina', entry('Once'));
    await Promise.all([flushEntries('amina'), flushEntries('amina')]);
    expect(sent()).toEqual(['Once']);
  });

  it('an entry written again while the first version is on its way still goes', async () => {
    queueEntry('amina', entry('First words'));
    rpc.mockImplementationOnce(async () => { queueEntry('amina', entry('Better words')); return { data: 1, error: null }; });
    await flushEntries('amina');
    expect(pendingEntries('amina').map((e) => e.reflection)).toEqual(['Better words']);
    await flushEntries('amina');
    expect(rpc.mock.calls[0]?.[1].p.client_id).toBe(rpc.mock.calls[1]?.[1].p.client_id);
  });

  it('“not allowed” drops it for the signed-in member, but not when the sign-in has gone', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'not_allowed' } });
    queueEntry('amina', entry('Kept'));
    signedIn(null);
    expect(await flushEntries('amina')).toMatchObject({ refused: 0, offline: true });
    expect(pendingEntries('amina')).toHaveLength(1);
    signedIn('amina');
    expect(await flushEntries('amina')).toMatchObject({ refused: 1, refusedReason: 'not_allowed' });
    expect(pendingEntries('amina')).toHaveLength(0);
  });
});

describe('what was saved before owners were kept', () => {
  const old = (reflection: string) => window.localStorage.setItem(QUEUE, JSON.stringify([{ ...entry(reflection), client_id: 'c1' }]));

  it('belongs to the signed-in member when nothing here names anyone else', async () => {
    old('Mine');
    window.localStorage.setItem(OLD_DRAFT, JSON.stringify({ day: DAY, reflection: 'My draft' }));
    queueTick({ userId: 'amina', taskId: 't', day: DAY, done: true });
    expect(loadDraft('amina', DAY)?.reflection).toBe('My draft');
    expect(raw(OLD_DRAFT)).toBeNull();
    await flushEntries('amina');
    expect(rpc.mock.calls[0]?.[1].p).toMatchObject({ reflection: 'Mine', client_id: 'c1' });
  });

  it.each([
    ['a waiting tick', () => queueTick({ userId: 'maryam', taskId: 't', day: DAY, done: true })],
    ['another member’s draft', () => saveDraft('maryam', { day: DAY })],
    ['a seen weekly story', () => window.localStorage.setItem('wmt.weekly-story.s.maryam.2027-03-01', '1')],
    ['placed actions', () => window.localStorage.setItem('wmt.place-actions.maryam', '{}')],
    ['a Qur’an session', () => window.localStorage.setItem('wmt.quran.focus.v1:s:maryam', '{}')],
  ])('is kept, unshown and unsent, when %s names another member', async (_, name) => {
    old('Whose?');
    window.localStorage.setItem(OLD_DRAFT, JSON.stringify({ day: DAY, reflection: 'Whose draft?' }));
    name();
    expect(loadDraft('amina', DAY)).toBeNull();
    await flushEntries('amina');
    expect(rpc).not.toHaveBeenCalled();
    // Decided once: it doesn't become hers when the other name goes.
    window.localStorage.removeItem('wmt.pending-ticks.v1');
    window.localStorage.removeItem('wmt.journal-drafts.v2');
    Object.keys(window.localStorage).filter((k) => k.includes('maryam')).forEach((k) => window.localStorage.removeItem(k));
    expect(pendingEntries('amina')).toHaveLength(0);
    expect(loadDraft('amina', DAY)).toBeNull();
    expect(raw(QUEUE)).toMatchObject([{ reflection: 'Whose?', user_id: null }]);
    expect(raw(OLD_DRAFT)).toMatchObject({ reflection: 'Whose draft?', user_id: null });
  });
});

describe('a phone with no room left (NO-LIMITS)', () => {
  const real = Storage.prototype.setItem;
  /** Room for this many characters in all, as a real phone counts them. */
  const room = (most: number) => vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
    const others = Object.keys(this).filter((k) => k !== key).reduce((n, k) => n + k.length + (this.getItem(k)?.length ?? 0), 0);
    if (others + key.length + value.length > most) throw new DOMException('full', 'QuotaExceededError');
    real.call(this, key, value);
  });
  afterEach(() => vi.restoreAllMocks());
  const long = 'ب'.repeat(20_000);

  it('the draft makes room for the entry it became', async () => {
    room(25_000);
    saveDraft('amina', { day: DAY, reflection: long });
    queueEntry('amina', entry(long));
    expect(raw(QUEUE)).toHaveLength(1);
    expect(loadDraft('amina', DAY)).toBeNull();
    rpc.mockRejectedValueOnce(new Error('offline'));
    expect(await flushEntries('amina')).toMatchObject({ offline: true });
    expect((await flushEntries('amina')).unkept).toBeUndefined();
    expect(sent()).toEqual([long, long]);
  });

  it('with no room at all it is still sent, whole, and the draft is let go', async () => {
    room(200);
    queueEntry('amina', entry(long));
    const result = await flushEntries('amina');
    expect(result).toMatchObject({ sent: 1, offline: false });
    expect(result.unkept).toBeUndefined();
    expect(sent()).toEqual([long]);
    expect(pendingEntries('amina')).toEqual([]);
  });

  it('no room and no connection: it says so, keeps it while the app is open, and sends it later', async () => {
    room(200);
    rpc.mockRejectedValueOnce(new Error('offline'));
    queueEntry('amina', entry(long));
    expect(await flushEntries('amina')).toMatchObject({ sent: 0, offline: true, unkept: true });
    expect(pendingEntries('amina')).toHaveLength(1);
    expect(await flushEntries('amina')).toMatchObject({ sent: 1, offline: false });
    expect(pendingEntries('amina')).toEqual([]);
  });

  const onPhone = () => (raw('wmt.journal-drafts.v2') as Record<string, { reflection: string }> | null)?.amina?.reflection;

  it('the older draft that did fit stays on the phone until the entry goes, and the form shows the latest words', async () => {
    saveDraft('amina', { day: DAY, reflection: 'short' });
    room(400);
    saveDraft('amina', { day: DAY, reflection: long });
    rpc.mockRejectedValueOnce(new Error('offline'));
    queueEntry('amina', entry(long));
    await flushEntries('amina');
    expect(onPhone()).toBe('short');
    expect(loadDraft('amina', DAY)?.reflection).toBe(long);
    // #1064's way in: once the full entry has gone, a shorter draft mustn't be there to be closed over it.
    await flushEntries('amina');
    expect(onPhone()).toBeUndefined();
    expect(loadDraft('amina', DAY)).toBeNull();
  });

  it('a retry sends the same words again, never fewer', async () => {
    saveDraft('amina', { day: DAY, reflection: 'short' });
    room(400);
    rpc.mockRejectedValueOnce(new Error('offline'));
    queueEntry('amina', entry(long));
    await flushEntries('amina');
    queueEntry('amina', entry(loadDraft('amina', DAY)?.reflection ?? ''));
    await flushEntries('amina');
    expect(sent()).toEqual([long, long]);
    expect(pendingEntries('amina')).toEqual([]);
  });

  it('what was typed after it was held isn’t thrown away when the held one goes', async () => {
    room(200);
    rpc.mockRejectedValueOnce(new Error('offline'));
    queueEntry('amina', entry(long));
    await flushEntries('amina');
    saveDraft('amina', { day: DAY, mood: 4, gratitude: '', reflection: long + ' and more' });
    await flushEntries('amina');
    expect(loadDraft('amina', DAY)?.reflection).toBe(long + ' and more');
    clearDraft('amina');
  });
});

describe('before signing out', () => {
  it('tries once, and gives up after a few seconds without losing it', async () => {
    vi.useFakeTimers();
    queueEntry('amina', entry('Slow'));
    rpc.mockReturnValue(new Promise(() => undefined));
    let left = false;
    void sendBeforeLeaving('amina').then(() => { left = true; });
    await vi.advanceTimersByTimeAsync(LAST_TRY_MS - 1);
    expect(left).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(left).toBe(true);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(pendingEntries('amina')).toHaveLength(1);
    vi.useRealTimers();
  });

  it('doesn’t wait with no connection, or with nothing to send', async () => {
    await sendBeforeLeaving('amina');
    queueEntry('amina', entry('Later'));
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await sendBeforeLeaving('amina');
    online.mockRestore();
    expect(rpc).not.toHaveBeenCalled();
  });
});
