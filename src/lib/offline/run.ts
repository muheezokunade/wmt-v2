import type { QueryClient } from '@tanstack/react-query';
import { holdUpdates } from '../../app/appUpdate';
import { myBeltKey } from '../belts';
import { overdueKey } from '../overdue';
import { myDayKey, type DayTask, type MyDay } from '../today';
import { openOffline } from './index';
import { TICKS } from './tap';
import type { Send, StoreEvent } from './types';

/**
 * OFFLINE-1: what goes on for as long as a member uses the app, whichever screen is open: what waits is sent, and the
 * screens' data follows what the server took. Asked for by more than one part of the app, it runs once.
 */
const running = new Map<string, { asked: number; stop: () => void }>();

/** A burst of answers (a day's ticks, back online) makes one read. */
const SETTLE_MS = 200;
/** How long a tab with the version from before the store gets to send its own ticks, before they go from here. */
export const OLD_TAB_MS = 5000;
const first = (key: readonly unknown[]) => key.slice(0, 1);
const DAY_KEYS = [first(myDayKey('', '')), first(myBeltKey('', '')), first(overdueKey('', ''))];
const ENTRY_KEYS = [['journal-closed'], ['journal-history'], ['gratitude-streak']];

export function run(memberId: string, client: QueryClient): () => void {
  const one = running.get(memberId) ?? { asked: 0, stop: begin(memberId, client) };
  one.asked += 1;
  running.set(memberId, one);
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    one.asked -= 1;
    if (one.asked) return;
    running.delete(memberId);
    one.stop();
  };
}

function begin(memberId: string, client: QueryClient): () => void {
  let ended = false;
  const stops: Array<() => void> = [];
  void openOffline(memberId).then(({ store, sender }) => {
    if (ended) return;

    let timer: ReturnType<typeof setTimeout> | undefined;
    const stale = new Set<readonly unknown[]>();
    const readKeys = (keys: Array<readonly unknown[]>) => {
      for (const key of keys) stale.add(key);
      timer ??= setTimeout(() => {
        timer = undefined;
        for (const queryKey of stale) void client.invalidateQueries({ queryKey });
        stale.clear();
      }, SETTLE_MS);
    };
    const readAgain = (send: Send) => readKeys(send.kind === 'entry' ? [...ENTRY_KEYS, ...DAY_KEYS] : DAY_KEYS);

    // TWO-TABS: a tab with the version from before the store keeps its ticks in the old list, and sends them itself. The
    // day here follows, and what that tab leaves behind goes from here.
    let leftBehind: ReturnType<typeof setTimeout> | undefined;
    const oldTab = (event: StorageEvent) => {
      if (event.key !== TICKS) return;
      readKeys(DAY_KEYS);
      clearTimeout(leftBehind);
      leftBehind = setTimeout(() => void sender.flush().catch(() => undefined), OLD_TAB_MS);
    };
    window.addEventListener('storage', oldTab);

    // The app doesn't reload itself for an update while something is only in memory: that would lose it.
    let letGo: (() => void) | null = null;
    const hold = async () => {
      const only = (await store.waiting()).some((s) => s.inMemory);
      if (only && !ended) letGo ??= holdUpdates();
      else {
        letGo?.();
        letGo = null;
      }
    };

    const hear = (event: StoreEvent) => {
      if (event.type === 'changed') void hold();
      if (event.type === 'refused') readAgain(event.refused.send);
      if (event.type === 'sent') void show(client, event.send).then(() => readAgain(event.send));
    };
    stops.push(store.subscribe(hear), sender.start(), () => {
      letGo?.();
      clearTimeout(timer);
      clearTimeout(leftBehind);
      window.removeEventListener('storage', oldTab);
    });
    void hold();
  }).catch(() => undefined);
  return () => {
    ended = true;
    stops.forEach((stop) => stop());
  };
}

/** G-03, as in Today: the day on the screen gets the tick, and a read from before it can't bring the old copy back. */
async function show(client: QueryClient, send: Send): Promise<void> {
  if (send.kind !== 'tick') return;
  const queryKey = first(myDayKey('', ''));
  await client.cancelQueries({ queryKey });
  const mark = (t: DayTask) => (t.id === send.taskId ? { ...t, done: send.done } : t);
  client.setQueriesData<MyDay>({ queryKey }, (d) => (d && d.day === send.day && (d.tasks.some((t) => t.id === send.taskId) || d.bonus?.some((t) => t.id === send.taskId)) ? { ...d, tasks: d.tasks.map(mark), bonus: d.bonus?.map(mark) } : d));
}
