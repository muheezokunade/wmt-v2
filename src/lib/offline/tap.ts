import type { EntrySend, MadeTick, RefusedReason, Send, TickSend } from './types';

/**
 * OFFLINE-1: a tap, written down on the phone in the moment it is made. This much is in Today's first download. The rest
 * of what is kept in localStorage, and why it is there, is in oldQueues.ts, which loads with the store.
 */
export const TICKS = 'wmt.pending-ticks.v1';
const ASIDE = 'wmt.offline-item:';

/** One version of one change, wherever it is kept. */
export type Item = {
  rev: string;
  send: Send;
  refused?: { reason: RefusedReason; at: number };
  /** An entry from the old queue, which didn't note when it was written: it never takes the place of another for that day. */
  undated?: boolean;
};

export type OldTick = { id: string; userId: string; taskId: string; day: string; done: boolean; tickedAt: string };

export const newId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));

export function read(key: string): unknown[] {
  try {
    const list: unknown = JSON.parse(window.localStorage.getItem(key) ?? '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export const text = (value: unknown): value is string => typeof value === 'string' && value !== '';
export const isTick = (x: unknown): x is OldTick => {
  const t = x as OldTick | null;
  return Boolean(t) && text(t!.id) && text(t!.userId) && text(t!.taskId) && text(t!.day) && typeof t!.done === 'boolean' && !Number.isNaN(Date.parse(t!.tickedAt));
};

function tickItem(t: OldTick): Item {
  const send: TickSend = { kind: 'tick', id: t.id, spaceId: null, day: t.day, taskId: t.taskId, done: t.done, madeAt: Date.parse(t.tickedAt), attempts: 0 };
  return { rev: t.id, send };
}
export const oldTicks = (memberId: string): Item[] => read(TICKS).filter(isTick).filter((t) => t.userId === memberId).map(tickItem);

export const asideKey = (memberId: string, rev: string) => `${ASIDE}${memberId}:${rev}`;

/**
 * What is kept under a key of its own: a piece of work that waits (`item`), or a note that one is finished with here
 * (`gone`), because it was moved, or sent without the database. What was sent says so in the note until the database has
 * heard: the same tick, or an older entry for that day, may wait in there and must not go out after it. The note takes
 * the place of the item in one write, and is shorter, so it fits on a full phone. An entry's words are not in it.
 */
export type Aside = { rev: string; n: number; item?: Item; gone?: number; sent?: Sent };
export type Sent = Pick<TickSend, 'kind' | 'day' | 'taskId' | 'done' | 'madeAt'> | Pick<EntrySend, 'kind' | 'spaceId' | 'day' | 'madeAt'>;

export function aside(memberId: string): Aside[] {
  const start = asideKey(memberId, '');
  const found: Aside[] = [];
  for (let i = 0; i < window.localStorage.length; i += 1) {
    const key = window.localStorage.key(i);
    if (!key?.startsWith(start)) continue;
    try {
      const one = JSON.parse(window.localStorage.getItem(key) ?? 'null') as Aside | null;
      if (one?.item?.send || one?.gone) found.push({ ...one, rev: key.slice(start.length) });
    } catch {
      // Not ours, or cut short.
    }
  }
  return found.sort((x, y) => x.n - y.n || (x.item?.send.madeAt ?? 0) - (y.item?.send.madeAt ?? 0));
}
export const keep = (memberId: string, { rev, ...one }: Aside) => window.localStorage.setItem(asideKey(memberId, rev), JSON.stringify(one));

/** The time of the last tap on each action, as far as this page knows: a later tap has to have a later time. */
const lastTap = new Map<string, number>();
const actionKey = (memberId: string, { day, taskId }: Pick<TickSend, 'day' | 'taskId'>) => `${memberId}|${day}|${taskId}`;
export function knowTap(memberId: string, send: Pick<TickSend, 'day' | 'taskId' | 'madeAt'>): void {
  const key = actionKey(memberId, send);
  lastTap.set(key, Math.max(send.madeAt, lastTap.get(key) ?? 0));
}

/**
 * A tap, written down before this returns, so that it outlives a page that closes straight after. The store moves it
 * into the database. Always later than an earlier tap that this still knows of, whatever the phone's clock says.
 */
export function madeTick(memberId: string, spaceId: string, { taskId, day, done }: Pick<TickSend, 'taskId' | 'day' | 'done'>, now = new Date()): MadeTick {
  const send: TickSend = { kind: 'tick', id: newId(), spaceId, day, taskId, done, madeAt: Math.max(now.getTime(), (lastTap.get(actionKey(memberId, { day, taskId })) ?? 0) + 1), attempts: 0 };
  try {
    const own = aside(memberId);
    const known = new Set(own.map((x) => x.rev));
    const earlier = [...own.map((x) => (x.gone ? x.sent : x.item?.send)), ...oldTicks(memberId).flatMap((i) => (known.has(i.rev) ? [] : [i.send]))];
    for (const x of earlier) if (x?.kind === 'tick' && x.taskId === taskId && x.day === day) send.madeAt = Math.max(send.madeAt, x.madeAt + 1);
    knowTap(memberId, send);
    keep(memberId, { rev: send.id, n: (own.at(-1)?.n ?? 0) + 1, item: { rev: send.id, send } });
    // Some browsers accept a write and keep nothing.
    return { send, onPhone: window.localStorage.getItem(asideKey(memberId, send.id)) !== null };
  } catch {
    return { send, onPhone: false };
  }
}
