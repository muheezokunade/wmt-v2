/**
 * TEN-MINUTES (#830, 24 Dec): a voice note is written to this phone while it's recorded, a second or so at a time, so a
 * closed tab, a flat battery or a line that won't send doesn't lose it. It stays here until it's sent, recorded again,
 * or the member signs out. Where the phone won't keep it (private browsing, no space), recording goes on as before.
 */
const DB = 'wmt-voice';
const PARTS = 'parts';
/** Long past any missed day's deadline. */
const KEEP_MS = 7 * 86_400_000;

type Part = { bytes: ArrayBuffer; type: string; seconds: number; at: number };
export type KeptNote = { parts: Uint8Array[]; type: string; seconds: number };

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const asked = indexedDB.open(DB, 1);
    asked.onupgradeneeded = () => asked.result.createObjectStore(PARTS);
    asked.onsuccess = () => {
      // Signing out removes the whole store: don't stand in its way.
      asked.result.onversionchange = () => asked.result.close();
      resolve(asked.result);
    };
    asked.onerror = () => reject(asked.error ?? new Error('No storage'));
  });
}

/** Some phones' storage never answers. No step waits longer than this, so neither Record nor the steps after it are held up. */
export const STORAGE_WAIT_MS = 2000;

/** Gives up after STORAGE_WAIT_MS. An answer that comes later is ignored (a database it opened is closed). */
function inTime<T>(work: Promise<T>, onLate?: (value: T) => void): Promise<T> {
  let late = false;
  void work.then((value) => { if (late) onLate?.(value); }, () => undefined);
  return Promise.race([work, new Promise<never>((_, reject) => setTimeout(() => { late = true; reject(new Error('Storage didn\'t answer')); }, STORAGE_WAIT_MS))]);
}

async function use<T>(mode: IDBTransactionMode, work: (parts: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await inTime(open(), (late) => late.close());
  try {
    return await inTime(new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(PARTS, mode);
      const request = work(transaction.objectStore(PARTS));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = transaction.onerror = () => reject(transaction.error ?? new Error('Not kept'));
    }));
  } finally {
    db.close();
  }
}

const all = (name: string) => IDBKeyRange.bound([name, 0], [name, Infinity]);
let queue: Promise<unknown> = Promise.resolve();
/** One after another, in the order they were asked for: a part must not land after its note was thrown away. */
function inTurn<T>(work: () => Promise<T>, otherwise: T): Promise<T> {
  const next = queue.then(work).catch(() => otherwise);
  queue = next;
  return next;
}

/** Adds to a note, from part `n`. `name` says whose it is and what it's for. */
export function keepPart(name: string, n: number, bytes: Uint8Array, type: string, seconds: number): void {
  const part: Part = { bytes: bytes.slice().buffer as ArrayBuffer, type, seconds, at: Date.now() };
  void inTurn(() => use<IDBValidKey>('readwrite', (parts) => parts.put(part, [name, n])), undefined);
}

export function keptNote(name: string): Promise<KeptNote | null> {
  return inTurn(async () => {
    const parts = await use<Part[]>('readonly', (store) => store.getAll(all(name)));
    const last = parts.at(-1);
    if (!last) return null;
    if (Date.now() - last.at > KEEP_MS) {
      await use('readwrite', (store) => store.delete(all(name)));
      return null;
    }
    return { parts: parts.map((p) => new Uint8Array(p.bytes)), type: last.type, seconds: last.seconds };
  }, null);
}

export function forgetNote(name: string): Promise<void> {
  return inTurn(async () => { await use('readwrite', (parts) => parts.delete(all(name))); }, undefined);
}

/**
 * Deletes every part older than KEEP_MS, whoever's it is: a note nobody came back for doesn't stay on the phone. Run when the
 * app opens (AppShell). keptNote also deletes a note of its own that is too old.
 */
export function forgetOldNotes(now = Date.now()): Promise<void> {
  return inTurn(async () => {
    const db = await inTime(open(), (late) => late.close());
    try {
      await inTime(new Promise<void>((resolve, reject) => {
        const transaction = db.transaction(PARTS, 'readwrite');
        const walk = transaction.objectStore(PARTS).openCursor();
        walk.onsuccess = () => {
          const at = walk.result;
          if (!at) return;
          if (now - (at.value as Part).at > KEEP_MS) at.delete();
          at.continue();
        };
        transaction.oncomplete = () => resolve();
        transaction.onabort = transaction.onerror = () => reject(transaction.error ?? new Error('Not swept'));
      }));
    } finally {
      db.close();
    }
  }, undefined);
}
