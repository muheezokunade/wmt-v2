// TEN-MINUTES (#830, Reviewer 24 Dec 10:06): storage that never answers holds nothing up, and a note older than 7 days is
// deleted from the phone, whoever's it is.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Key = [string, number];
const later = (a: Key, b: Key) => (a[0] === b[0] ? a[1] - b[1] : a[0] < b[0] ? -1 : 1);
const range = (lower: Key, upper: Key) => ({ includes: (k: Key) => later(k, lower) >= 0 && later(k, upper) <= 0 });
type Range = ReturnType<typeof range>;

/** Just enough of IndexedDB for lib/keptNote: one store of [name, n] keys. */
function memoryStorage() {
  const rows = new Map<string, { key: Key; value: unknown }>();
  const sorted = () => [...rows.values()].sort((a, b) => later(a.key, b.key));
  return {
    rows,
    indexedDB: {
      open() {
        const asked: Record<string, unknown> & { result?: unknown } = {};
        setTimeout(() => {
          const db = {
            createObjectStore: () => undefined,
            close: () => undefined,
            transaction() {
              const tx: Record<string, unknown> & { oncomplete?: () => void } = {};
              const done = () => setTimeout(() => tx.oncomplete?.(), 0);
              const request = (result: unknown) => { done(); return { result }; };
              tx.objectStore = () => ({
                put: (value: unknown, key: Key) => { rows.set(JSON.stringify(key), { key, value }); return request(key); },
                getAll: (r: Range) => request(sorted().filter((row) => r.includes(row.key)).map((row) => row.value)),
                delete: (r: Range) => { for (const row of sorted()) if (r.includes(row.key)) rows.delete(JSON.stringify(row.key)); return request(undefined); },
                openCursor() {
                  const walk: Record<string, unknown> & { result?: unknown; onsuccess?: () => void } = {};
                  const list = sorted();
                  let i = 0;
                  const step = () => setTimeout(() => {
                    const row = list[i];
                    walk.result = row ? { value: row.value, delete: () => rows.delete(JSON.stringify(row.key)), continue: () => { i += 1; step(); } } : null;
                    walk.onsuccess?.();
                    if (!row) done();
                  }, 0);
                  step();
                  return walk;
                },
              });
              return tx;
            },
          };
          asked.result = db;
          (asked.onupgradeneeded as (() => void) | undefined)?.();
          (asked.onsuccess as () => void)();
        }, 0);
        return asked;
      },
    },
  };
}

/** A phone whose storage never answers: open() is asked and nothing ever comes back. */
const silentStorage = { open: () => ({}) };

const realDB = globalThis.indexedDB;
const realRange = globalThis.IDBKeyRange;
function use(storage: unknown) {
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: storage });
  Object.defineProperty(globalThis, 'IDBKeyRange', { configurable: true, value: { bound: range } });
}
beforeEach(() => { vi.resetModules(); });
afterEach(() => {
  vi.useRealTimers();
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: realDB });
  Object.defineProperty(globalThis, 'IDBKeyRange', { configurable: true, value: realRange });
});

describe('TEN-MINUTES: storage that never answers', () => {
  it('gives up after 2 seconds, and the steps after it still run', async () => {
    vi.useFakeTimers();
    use(silentStorage);
    const kept = await import('./keptNote');
    let looked: unknown = 'waiting';
    void kept.keptNote('amina item-1').then((note) => { looked = note; });
    kept.keepPart('amina item-1', 0, new Uint8Array([1]), 'audio/webm', 4);
    let forgot = false;
    void kept.forgetNote('amina item-1').then(() => { forgot = true; });
    await vi.advanceTimersByTimeAsync(1_999);
    expect(looked).toBe('waiting');
    await vi.advanceTimersByTimeAsync(1);
    expect(looked).toBeNull();
    // Each step in the queue has its own 2 seconds: none of them waits for ever.
    await vi.advanceTimersByTimeAsync(4_000);
    expect(forgot).toBe(true);
  });
});

describe('TEN-MINUTES: a note older than 7 days', () => {
  const DAY = 86_400_000;

  it('is deleted when the app opens, whatever its name; newer notes stay', async () => {
    const phone = memoryStorage();
    use(phone.indexedDB);
    const kept = await import('./keptNote');
    const now = Date.parse('2026-12-24T09:00:00Z');
    const at = vi.spyOn(Date, 'now');
    at.mockReturnValue(now - 8 * DAY);
    kept.keepPart('amina item-1', 0, new Uint8Array([1]), 'audio/webm', 4);
    kept.keepPart('amina item-1', 1, new Uint8Array([2]), 'audio/webm', 8);
    kept.keepPart('halima rant', 0, new Uint8Array([3]), 'audio/webm', 4);
    at.mockReturnValue(now - 1 * DAY);
    kept.keepPart('amina item-2', 0, new Uint8Array([4]), 'audio/webm', 4);
    at.mockReturnValue(now);
    await kept.forgetOldNotes(now);
    expect([...phone.rows.values()].map((row) => row.key)).toEqual([['amina item-2', 0]]);
    at.mockRestore();
  });

  it('is deleted when it is looked for, and not offered', async () => {
    const phone = memoryStorage();
    use(phone.indexedDB);
    const kept = await import('./keptNote');
    const now = Date.parse('2026-12-24T09:00:00Z');
    const at = vi.spyOn(Date, 'now');
    at.mockReturnValue(now - 8 * DAY);
    kept.keepPart('amina item-1', 0, new Uint8Array([1]), 'audio/webm', 4);
    at.mockReturnValue(now);
    await expect(kept.keptNote('amina item-1')).resolves.toBeNull();
    expect(phone.rows.size).toBe(0);
    at.mockRestore();
  });

  it('a note from yesterday is still there', async () => {
    const phone = memoryStorage();
    use(phone.indexedDB);
    const kept = await import('./keptNote');
    const now = Date.parse('2026-12-24T09:00:00Z');
    const at = vi.spyOn(Date, 'now');
    at.mockReturnValue(now - DAY);
    kept.keepPart('amina item-1', 0, new Uint8Array([7]), 'audio/webm', 4);
    at.mockReturnValue(now);
    await kept.forgetOldNotes(now);
    await expect(kept.keptNote('amina item-1')).resolves.toMatchObject({ type: 'audio/webm', seconds: 4 });
    at.mockRestore();
  });
});
