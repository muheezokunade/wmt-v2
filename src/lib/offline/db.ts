/** The little of IndexedDB the store needs: opening, and a transaction that is a promise. */

export const TABLES = ['sends', 'ticks', 'days', 'refused', 'copies', 'moved', 'meta'] as const;
export type Table = (typeof TABLES)[number];
export type Tables = Record<Table, IDBObjectStore>;

const PREFIX = 'wmt-offline:';
export const dbName = (memberId: string) => `${PREFIX}${memberId}`;

/** iPhones sometimes never answer the first open after a cold start. Work goes on without; a late answer is still used. */
export const OPEN_MS = 3000;

export const ask = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

export function openDb(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    // Reading `indexedDB` can throw by itself where storage is blocked.
    const request = window.indexedDB.open(name, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      // In the order they were made. `rev` names one version of one change.
      db.createObjectStore('sends', { keyPath: 'seq', autoIncrement: true }).createIndex('rev', 'rev', { unique: true });
      db.createObjectStore('ticks', { keyPath: ['day', 'taskId'] }).createIndex('day', 'day');
      db.createObjectStore('days', { keyPath: ['spaceId', 'day'] });
      db.createObjectStore('refused', { keyPath: 'send.id' });
      db.createObjectStore('copies');
      db.createObjectStore('moved');
      db.createObjectStore('meta');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Resolves when it is gone, or was never possible here. Rejects when the browser doesn't say. */
export function removeDb(name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    setTimeout(() => reject(new Error('The phone did not confirm that the data was removed')), OPEN_MS);
    try {
      const request = window.indexedDB.deleteDatabase(name);
      request.onsuccess = () => resolve();
      request.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

/**
 * Everything `work` asks for happens, or none of it. Resolves only once it is written. `work` may await only requests
 * of this transaction: anything else lets the browser finish it early.
 */
export function transact<T>(db: IDBDatabase, mode: IDBTransactionMode, work: (tables: Tables) => Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    // 'strict': written to the disk itself before it says so, so a flat battery doesn't take a tick with it.
    const tx = db.transaction([...TABLES], mode, mode === 'readwrite' ? { durability: 'strict' } : undefined);
    let result: T;
    let failure: unknown;
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(failure ?? tx.error ?? new DOMException('The transaction was stopped', 'AbortError'));
    work(Object.fromEntries(TABLES.map((name) => [name, tx.objectStore(name)])) as Tables).then(
      (value) => { result = value; },
      (error: unknown) => {
        failure = tx.error ?? error;
        try {
          tx.abort();
        } catch {
          // Already stopped by the request that failed.
        }
      },
    );
  });
}

export const isFull = (error: unknown) => (error as { name?: string } | null)?.name === 'QuotaExceededError';
