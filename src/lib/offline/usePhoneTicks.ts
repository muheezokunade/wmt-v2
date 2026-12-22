import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { keepSending, offlineOn, openOffline } from './index';
import { madeTick } from './oldQueues';
import type { RefusedReason } from './types';

/** What Today shows of the member's own ticks, and does with a tap. In place of ticks.ts, which it follows. */
export type PhoneTicks = {
  /** Lies over the day the server sent. */
  pending: Map<string, boolean>;
  /** Actions with a tap that is only in memory. */
  unsaved: Set<string>;
  tick: (taskId: string, done: boolean) => void;
  flush: () => Promise<void>;
};

type Shown = { of: string; pending: Map<string, boolean>; unsaved: Set<string> };
const NONE = { pending: new Map<string, boolean>(), unsaved: new Set<string>() };
const SETTLE_MS = 200;

/** Null with the switch off: Today then does what it always did. `updatedAt`: when the day on the screen was read. */
export const usePhoneTicks: typeof useIt | (() => null) = offlineOn ? useIt : () => null;

function useIt(spaceId: string, userId: string | null, day: string | null, updatedAt: number, onRefused: (reasons: RefusedReason[]) => void): PhoneTicks {
  const client = useQueryClient();
  const of = `${userId}|${spaceId}|${day}`;
  const [shown, setShown] = useState<Shown>({ of: '', ...NONE });
  // A tap shows at once; the phone's own answer takes over a moment later.
  const [taps, setTaps] = useState<Array<{ of: string; taskId: string; done: boolean }>>([]);

  useEffect(() => (userId ? keepSending(userId, client) : undefined), [userId, client]);

  const latest = useRef(0);
  const read = useCallback(async () => {
    if (!userId || !day) return;
    latest.current += 1;
    const turn = latest.current;
    const { store } = await openOffline(userId);
    const [pending, waiting] = await Promise.all([store.ticksFor(spaceId, day, updatedAt), store.waiting(spaceId)]);
    if (turn !== latest.current) return;
    const unsaved = new Set(waiting.flatMap((s) => (s.kind === 'tick' && s.inMemory && s.day === day ? [s.taskId] : [])));
    setShown({ of, pending, unsaved });
  }, [spaceId, userId, day, updatedAt, of]);

  const say = useRef(onRefused);
  useEffect(() => { say.current = onRefused; });
  const readNow = useRef(read);
  useEffect(() => {
    readNow.current = read;
    void read().catch(() => undefined);
  }, [read]);

  useEffect(() => {
    if (!userId) return undefined;
    let here = true;
    let stop = () => {};
    let timer: ReturnType<typeof setTimeout> | undefined;
    let reasons: RefusedReason[] = [];
    void openOffline(userId).then(({ store }) => {
      if (!here) return;
      stop = store.subscribe((event) => {
        if (event.type === 'changed') void readNow.current().catch(() => undefined);
        if (event.type !== 'refused' || event.refused.send.kind !== 'tick') return;
        reasons.push(event.refused.reason);
        // Several at once are one message.
        timer ??= setTimeout(() => {
          timer = undefined;
          say.current(reasons);
          reasons = [];
        }, SETTLE_MS);
      });
    }).catch(() => undefined);
    return () => {
      here = false;
      stop();
      clearTimeout(timer);
    };
  }, [userId]);

  const flush = useCallback(async () => {
    if (!userId) return;
    await (await openOffline(userId)).sender.flush();
    await readNow.current();
  }, [userId]);

  const tick = useCallback((taskId: string, done: boolean) => {
    if (!userId || !day) return;
    // On the phone before anything else, so it's still there if the app closes in this very moment.
    const made = madeTick(userId, spaceId, { taskId, day, done });
    const tap = { of, taskId, done };
    setTaps((all) => [...all, tap]);
    void (async () => {
      try {
        const { store } = await openOffline(userId);
        await store.addTick(spaceId, { taskId, day, done }, { made });
        await readNow.current();
      } finally {
        setTaps((all) => all.filter((t) => t !== tap));
      }
      await flush();
    })().catch(() => undefined);
  }, [spaceId, userId, day, of, flush]);

  const now = shown.of === of ? shown : NONE;
  const pending = new Map(now.pending);
  for (const t of taps) if (t.of === of) pending.set(t.taskId, t.done);
  return { pending, unsaved: now.unsaved, tick, flush };
}
