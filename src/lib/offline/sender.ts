import { newId, type Item } from './oldQueues';
import type { QueueStore } from './store';
import type { FlushReport, Outcome, Refused, Sender, Transport } from './types';

/**
 * OFFLINE-1: sends what waits, in order. iPhones have no background sync, so opening the app is what sends (start()).
 *
 * Once each: one tab sends at a time, and a change leaves the queue in the same step that notes the server's answer. If
 * the answer itself is lost on the way, the change goes again under the same id, and the server ignores the repeat.
 */

/** No answer by then counts as no connection. The change stays and goes again under the same id. */
export const SEND_MS = 20_000;
/** ticks.ts: the app has never sent a tick older than this. */
const TOO_OLD_MS = 14 * 24 * 60 * 60 * 1000;
/** This many unclear answers in a row and it's the server, not the change. */
const UNSURE_IN_A_ROW = 3;
/** How long a tab may take to see what another wrote to localStorage. */
const OTHER_TAB_MS = 150;
/** While the app is open and something waits. */
export const RETRY_MS = [15_000, 30_000, 60_000, 5 * 60_000];

/** Changes to the same thing keep their order; if one has to wait, the ones after it wait too. */
const thing = ({ send }: Item) => (send.kind === 'tick' ? `tick:${send.day}:${send.taskId}` : `entry:${send.spaceId}:${send.day}`);
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type Locks = Pick<LockManager, 'request'> | undefined;

export function createSender(store: QueueStore, transport: Transport, { locks = navigator.locks as Locks, sendMs = SEND_MS }: { locks?: Locks | null; sendMs?: number } = {}): Sender {
  const me = newId();
  const leaseMs = sendMs + 10_000;

  /** One page at a time. The browser lets go of its lock when a page closes; a lease (iOS before 15.4) runs out. */
  async function alone<T>(work: () => Promise<T>): Promise<T> {
    if (locks) return locks.request(`wmt-offline-send:${store.memberId}`, work) as Promise<T>;
    while (!(await store.lease(me, leaseMs))) await pause(500);
    try {
      return await work();
    } finally {
      await store.lease(me, 0);
    }
  }

  async function attempt(item: Item): Promise<Outcome> {
    const stop = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tooLong = new Promise<Outcome>((resolve) => {
      timer = setTimeout(() => {
        resolve({ status: 'offline' });
        stop.abort();
      }, sendMs);
    });
    try {
      return await Promise.race([transport(store.memberId, item.send, stop.signal), tooLong]);
    } catch {
      return { status: 'offline' };
    } finally {
      clearTimeout(timer);
    }
  }

  async function sendAll(): Promise<FlushReport> {
    const report: Omit<FlushReport, 'waiting'> = { sent: [], refused: [], stopped: null };
    const tried = new Set<string>();
    const held = new Set<string>();
    let unsure = 0;
    // Read again after each round: the member may have ticked more meanwhile.
    for (;;) {
      let round = (await store.queue()).filter((i) => !tried.has(i.rev));
      // What waits in localStorage, another tab may just have sent. We see that a moment late, so look twice.
      if (round.some((i) => store.isOutside(i.rev))) {
        await pause(OTHER_TAB_MS);
        round = (await store.queue()).filter((i) => !tried.has(i.rev));
      }
      if (!round.length) return finish(report);
      for (const item of round) {
        tried.add(item.rev);
        if (held.has(thing(item))) continue;
        if (!locks) await store.lease(me, leaseMs);
        if (!(await store.stillWaiting(item.rev))) continue;
        const old = item.send.kind === 'tick' && Date.now() - item.send.madeAt > TOO_OLD_MS;
        const outcome: Outcome = old ? { status: 'refused', reason: 'too_old' } : await attempt(item);
        if (outcome.status === 'offline' || outcome.status === 'signed-out') {
          report.stopped = outcome.status;
          return finish(report);
        }
        const refused: Refused | null = await store.settle(item, outcome);
        if (outcome.status === 'unsure') {
          held.add(thing(item));
          unsure += 1;
          if (unsure >= UNSURE_IN_A_ROW) {
            report.stopped = 'unsure';
            return finish(report);
          }
          continue;
        }
        unsure = 0;
        if (refused) report.refused.push(refused);
        else report.sent.push({ send: item.send, answer: outcome.status === 'sent' ? outcome.answer : undefined });
      }
    }
  }
  const finish = async (report: Omit<FlushReport, 'waiting'>): Promise<FlushReport> => ({ ...report, waiting: (await store.waiting()).length });

  // Many quick taps ask for many flushes. The one that runs next takes everything there is, so one is enough.
  let running: Promise<unknown> = Promise.resolve();
  let next: Promise<FlushReport> | null = null;
  function flush(): Promise<FlushReport> {
    if (next) return next;
    const mine = running.then(() => {
      next = null;
      return alone(sendAll);
    });
    next = mine;
    running = mine.catch(() => undefined);
    return mine;
  }

  function start(): () => void {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;
    let stopped = false;
    const go = async () => {
      clearTimeout(timer);
      const report = await flush().catch(() => null);
      if (stopped) return;
      clearTimeout(timer);
      if (report && !report.waiting) {
        failures = 0;
        return;
      }
      if (document.visibilityState === 'hidden') return;
      timer = setTimeout(go, RETRY_MS[Math.min(failures, RETRY_MS.length - 1)]);
      failures += 1;
    };
    const again = () => {
      failures = 0;
      void go();
    };
    const shown = () => {
      if (document.visibilityState === 'visible') again();
      else clearTimeout(timer);
    };
    again();
    window.addEventListener('online', again);
    // An installed app brought back from the background may give either of these.
    window.addEventListener('pageshow', shown);
    document.addEventListener('visibilitychange', shown);
    return () => {
      stopped = true;
      clearTimeout(timer);
      window.removeEventListener('online', again);
      window.removeEventListener('pageshow', shown);
      document.removeEventListener('visibilitychange', shown);
    };
  }

  return { flush, start };
}
