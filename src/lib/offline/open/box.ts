import type { MemberStore, Refused, Send, Unclaimed } from '../types';
import { titlesIn } from './copy';

/** OFFLINE-3: what's waiting and what was refused, as the screens show it. Never what she wrote: only that it's a journal entry. */
export type WaitingItem = {
  id: string;
  kind: Send['kind'];
  day: string;
  /** The action's name, for a tick. Null when this phone doesn't know it. */
  title: string | null;
  madeAt: number;
  /** False: only in memory (the phone is full, or storage is blocked), so closing the app loses it. */
  onPhone: boolean;
};
export type RefusedItem = WaitingItem & { reason: string };
export type Box = { waiting: WaitingItem[]; refused: RefusedItem[]; unclaimed: Unclaimed[] };
export const EMPTY_BOX: Box = { waiting: [], refused: [], unclaimed: [] };

/**
 * The agreement (types.ts) says at the time of a tap whether the phone could keep it, but not later. Asked for on #27;
 * a store that can say marks the send with `inMemory`.
 */
const isOnPhone = (send: Send): boolean => (send as Send & { inMemory?: boolean }).inMemory !== true;

/** Entries she has already said aren't hers. They stay on the phone for whoever wrote them, and she isn't asked again. */
const NOT_MINE = 'not-mine';

/** Everything of this member's, across her groups. */
export async function readBox(store: MemberStore): Promise<Box> {
  const [waiting, refused, unclaimed, not] = await Promise.all([
    store.waiting(), store.refused(), store.unclaimed(), store.copy<string[]>(null, NOT_MINE),
  ]);
  const titles = await titlesIn(store, [...waiting, ...refused.map((r) => r.send)]);
  const item = (send: Send): WaitingItem => ({
    id: send.id, kind: send.kind, day: send.day, madeAt: send.madeAt, onPhone: isOnPhone(send),
    title: send.kind === 'tick' ? (titles.get(send.taskId) ?? null) : null,
  });
  return {
    waiting: waiting.map(item),
    refused: refused.map((r: Refused) => ({ ...item(r.send), reason: r.reason })),
    unclaimed: unclaimed.filter((u) => !not?.value.includes(u.id)),
  };
}

export async function notMine(store: MemberStore, id: string): Promise<void> {
  const had = (await store.copy<string[]>(null, NOT_MINE))?.value ?? [];
  await store.saveCopy(null, NOT_MINE, [...had, id], Date.now());
}
