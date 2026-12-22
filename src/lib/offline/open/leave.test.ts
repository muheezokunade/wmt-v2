import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { standIn } from './standIn';
import { MEMBER_KEYS, NAMED_KEYS, PENDING_JOURNAL, PENDING_TICKS, PHONE_KEYS, SHARED_KEYS, OLD_DRAFT, DRAFTS, leavePhone, noteMemberHere, tidyPhone } from './leave';
import { acceptSignIn, openPass } from './pass';

// OFFLINE-5: signing out takes the member's data off the phone, however it's cut off, and nobody else's.
const signedIn = (id: string | null) => (id
  ? window.localStorage.setItem('wmt-auth', JSON.stringify({ refresh_token: 'r', user: { id } })) : window.localStorage.removeItem('wmt-auth'));
const tick = { kind: 'tick' as const, id: 't1', spaceId: 's1', day: '2027-01-10', madeAt: 1, attempts: 0, taskId: 'a', done: true };
const mine = { value: { spaces: [{ id: 's1' }] }, readAt: 1 };
const full = () => ({ waiting: [tick], copies: { '/mine': mine, 's1/today': { value: { day: {} }, readAt: 1 } } });

beforeEach(() => { window.localStorage.clear(); window.sessionStorage.clear(); });

describe('OFFLINE-5: signing out', () => {
  it('removes everything of hers and nothing of anyone else’s', async () => {
    const kit = standIn();
    kit.put('u1', full()); kit.put('u2', full());
    signedIn('u1'); acceptSignIn('u1'); noteMemberHere('u1');
    for (const key of MEMBER_KEYS) window.localStorage.setItem(key, 'hers');
    for (const key of ['wmt.place-actions.u1', 'wmt.place-actions.u2', 'wmt.weekly-story.s1.u1.2027-01-04', 'wmt.quran.focus.v1:s1:u1', 'wmt.quran.focus.v1:s1:u2', 'wmt.look']) window.localStorage.setItem(key, 'x');
    window.localStorage.setItem(PENDING_TICKS, JSON.stringify([{ id: '1', userId: 'u1' }, { id: '2', userId: 'u2' }]));
    await leavePhone(await kit.openStore('u1'), async () => signedIn(null));
    expect(kit.peek('u1')).toEqual({ waiting: [], refused: [], unclaimed: [], copies: {} });
    expect(kit.peek('u2').waiting).toHaveLength(1);
    expect(Object.keys(window.localStorage).sort()).toEqual([PENDING_TICKS, 'wmt.look', 'wmt.place-actions.u2', 'wmt.quran.focus.v1:s1:u2'].sort());
    expect(window.localStorage.getItem(PENDING_TICKS)).toBe('[{"id":"2","userId":"u2"}]');
    expect(openPass()).toBeNull();
  });

  it('journal entries and drafts: hers go, another member’s stay, and one with no owner never becomes the next member’s', async () => {
    const put = (key: string, value: unknown) => window.localStorage.setItem(key, JSON.stringify(value));
    const read = (key: string) => JSON.parse(window.localStorage.getItem(key) ?? 'null') as unknown;
    put(PENDING_JOURNAL, [{ day: 'a', user_id: 'u1' }, { day: 'b', user_id: 'u2' }, { day: 'c', user_id: null }, { day: 'd' }]);
    put(DRAFTS, { u1: { day: 'a' }, u2: { day: 'b' } });
    put(OLD_DRAFT, { day: 'd' });
    signedIn('u1');
    await leavePhone(await standIn().openStore('u1'), async () => signedIn(null));
    expect(read(PENDING_JOURNAL)).toEqual([{ day: 'b', user_id: 'u2' }, { day: 'c', user_id: null }, { day: 'd', user_id: null }]);
    expect(read(DRAFTS)).toEqual({ u2: { day: 'b' } });
    expect(read(OLD_DRAFT)).toEqual({ day: 'd', user_id: null });
  });

  it('a sign-out that failed removes nothing', async () => {
    const kit = standIn();
    kit.put('u1', full());
    signedIn('u1'); acceptSignIn('u1');
    await expect(leavePhone(await kit.openStore('u1'), async () => { throw new Error('offline'); })).rejects.toThrow('offline');
    await tidyPhone(kit.openStore);
    expect(kit.peek('u1').waiting).toHaveLength(1);
    expect(openPass()?.id).toBe('u1');
  });

  it('cut off after the sign-in ended: finished the next time the app opens', async () => {
    const kit = standIn();
    kit.put('u1', full());
    signedIn('u1');
    const store = await kit.openStore('u1');
    vi.spyOn(store, 'clear').mockRejectedValue(new Error('closed'));
    await leavePhone(store, async () => signedIn(null));
    expect(kit.peek('u1').waiting, 'still there').toHaveLength(1);
    await tidyPhone(kit.openStore);
    expect(kit.peek('u1').waiting).toHaveLength(0);
    expect(window.localStorage.getItem('wmt.offline.leaving')).toBeNull();
  });

  it('cut off before the sign-in ended: it never happened, and her work is safe', async () => {
    const kit = standIn();
    kit.put('u1', full());
    signedIn('u1');
    void leavePhone(await kit.openStore('u1'), () => new Promise(() => undefined));
    await tidyPhone(kit.openStore);
    expect(kit.peek('u1').waiting).toHaveLength(1);
  });

  it('cut off, and someone else has signed in since: what has no name on it is left for them', async () => {
    const kit = standIn();
    kit.put('u1', full());
    window.localStorage.setItem('wmt.offline.leaving', '["u1"]');
    window.localStorage.setItem('wmt.card-later', 'could be u2’s');
    signedIn('u2');
    await tidyPhone(kit.openStore);
    expect(kit.peek('u1').copies).toEqual({});
    expect(window.localStorage.getItem('wmt.card-later')).not.toBeNull();
  });

  it('a refused sign-in loses its copies, and keeps the work the server doesn’t have', async () => {
    const kit = standIn();
    kit.put('u1', full());
    noteMemberHere('u1');
    signedIn(null);
    await tidyPhone(kit.openStore);
    expect(kit.peek('u1').copies).toEqual({});
    expect(kit.peek('u1').waiting).toHaveLength(1);
  });
});

it('OFFLINE-5: every name the app stores something under is known to be a member’s or the phone’s', () => {
  const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]));
  const known = new Set<string>([...MEMBER_KEYS, ...PHONE_KEYS, ...NAMED_KEYS, ...SHARED_KEYS]);
  // Not stored: a download's name, an element's id, a radio group, a push message, window events.
  const notStored = /^wmt-(card\.png|payments-|push|splash|look|ayah-|my-data-)|^wmt:(look-changed|turnstile-interactive)/;
  const strays = files('src').filter((f) => /\.tsx?$/.test(f) && !/\.test\.|[\\/]dev[\\/]|standIn/.test(f)).flatMap((file) =>
    [...readFileSync(file, 'utf8').matchAll(/['"`](wmt[.:-][\w.:-]+)/g)].map((m) => m[1]!).filter((name) => !known.has(name) && !notStored.test(name)).map((name) => `${file}: ${name}`));
  expect(strays, 'add it to MEMBER_KEYS (signing out removes it) or PHONE_KEYS (it stays) in leave.ts').toEqual([]);
});
