import type { Added, MemberStore, OpenStore, Outcome, Refused, SavedCopy, Send, Sender, StoreEvent, Unclaimed } from '../types';
import type { OpenOffline } from './kit';

/**
 * A stand-in for OFFLINE-1's store, for the previews and tests only: the app itself never uses it. It follows types.ts,
 * in memory, or in localStorage when it has to outlive a reload.
 */
type Member = { waiting: Send[]; refused: Refused[]; unclaimed: Unclaimed[]; copies: Record<string, SavedCopy<unknown>> };
const nobody = (): Member => ({ waiting: [], refused: [], unclaimed: [], copies: {} });

export type StandIn = {
  /** Stands in for openOffline. */
  open: OpenOffline;
  openStore: OpenStore;
  senderFor: (store: MemberStore) => Sender;
  /** What the server says to each send. The default: yes when connected, no answer otherwise. */
  answer: (send: Send) => Outcome;
  /** The phone has no room. */
  full: boolean;
  put(memberId: string, what: Partial<Member>): void;
  peek(memberId: string): Member;
};

export function standIn(key?: string): StandIn {
  const listeners = new Map<string, Set<(event: StoreEvent) => void>>();
  let memory: Record<string, Member> = {};
  const load = () => (key ? (JSON.parse(window.localStorage.getItem(key) ?? '{}') as Record<string, Member>) : memory);
  const save = (all: Record<string, Member>) => { if (key) window.localStorage.setItem(key, JSON.stringify(all)); else memory = all; };
  const member = (id: string): Member => ({ ...nobody(), ...load()[id] });
  const tell = (id: string, event: StoreEvent) => [...(listeners.get(id) ?? [])].forEach((l) => l(event));
  const change = (id: string, next: Partial<Member>) => { save({ ...load(), [id]: { ...member(id), ...next } }); tell(id, { type: 'changed' }); };

  const kit: StandIn = {
    full: false,
    answer: () => (navigator.onLine ? { status: 'sent' } : { status: 'offline' }),
    put: change,
    peek: member,
    async open(memberId) {
      const store = await kit.openStore(memberId);
      return { store, sender: kit.senderFor(store) };
    },
    async openStore(memberId) {
      let seq = 0;
      const name = (spaceId: string | null, what: string) => `${spaceId ?? ''}/${what}`;
      const inSpace = (spaceId?: string) => (send: Send) => !spaceId || send.spaceId === null || send.spaceId === spaceId;
      function add<S extends Send>(send: S, memoryOnly: boolean): Added<S> {
        const loose = memoryOnly || kit.full;
        change(memberId, { waiting: [...member(memberId).waiting, loose ? ({ ...send, inMemory: true as const }) : send] });
        return { send, kept: loose ? { on: 'memory', why: memoryOnly ? 'asked' : 'full' } : { on: 'phone' } };
      }
      const store: MemberStore = {
        memberId,
        addTick: async (spaceId, tick, options) => add({
          kind: 'tick', id: `${memberId}-${Date.now()}-${(seq += 1)}`, spaceId, ...tick, madeAt: (options?.now ?? new Date()).getTime(), attempts: 0,
        }, options?.keep === 'memory'),
        async addEntry(entry, options) {
          const id = entry.client_id ?? `${memberId}-${Date.now()}-${(seq += 1)}`;
          change(memberId, { waiting: member(memberId).waiting.filter((w) => w.kind !== 'entry' || w.spaceId !== entry.space_id || w.day !== entry.day) });
          return add({
            kind: 'entry', id, spaceId: entry.space_id, day: entry.day, entry: { ...entry, client_id: id }, madeAt: (options?.now ?? new Date()).getTime(), attempts: 0,
          }, options?.keep === 'memory');
        },
        async ticksFor(spaceId, day) {
          const ticks = member(memberId).waiting.filter(inSpace(spaceId)).filter((w) => w.day === day);
          return new Map(ticks.flatMap((w) => (w.kind === 'tick' ? [[w.taskId, w.done] as const] : [])));
        },
        isClosed: async (spaceId, day) => member(memberId).waiting.some((w) => w.kind === 'entry' && w.spaceId === spaceId && w.day === day),
        waiting: async (spaceId) => member(memberId).waiting.filter(inSpace(spaceId)),
        refused: async (spaceId) => member(memberId).refused.filter((r) => inSpace(spaceId)(r.send)),
        dismissRefused: async (id) => change(memberId, { refused: member(memberId).refused.filter((r) => r.send.id !== id) }),
        unclaimed: async () => member(memberId).unclaimed,
        claim: async (id) => change(memberId, { unclaimed: member(memberId).unclaimed.filter((u) => u.id !== id) }),
        discardUnclaimed: async (id) => change(memberId, { unclaimed: member(memberId).unclaimed.filter((u) => u.id !== id) }),
        async saveCopy(spaceId, what, value, readAt) {
          const had = member(memberId).copies[name(spaceId, what)];
          if (kit.full || (had && had.readAt > readAt)) return false;
          change(memberId, { copies: { ...member(memberId).copies, [name(spaceId, what)]: { value: structuredClone(value), readAt } } });
          return true;
        },
        copy: async <T,>(spaceId: string | null, what: string) => (member(memberId).copies[name(spaceId, what)] as SavedCopy<T> | undefined) ?? null,
        async removeCopy(spaceId, what) {
          const { [name(spaceId, what)]: gone, ...copies } = member(memberId).copies;
          if (gone) change(memberId, { copies });
        },
        subscribe(listener) {
          const mine = listeners.get(memberId) ?? new Set();
          listeners.set(memberId, mine.add(listener));
          return () => void mine.delete(listener);
        },
        async clear() {
          const { [memberId]: gone, ...rest } = load();
          save(rest);
          if (gone) tell(memberId, { type: 'cleared' });
        },
        close: () => undefined,
      };
      return store;
    },
    senderFor(store) {
      const id = store.memberId;
      const sender: Sender = {
        async flush() {
          const sent: Array<{ send: Send; answer: unknown }> = [];
          const refused: Refused[] = [];
          let stopped: 'offline' | 'signed-out' | 'unsure' | null = null;
          for (const send of member(id).waiting) {
            const said = kit.answer(send);
            if (said.status === 'unsure') { stopped = 'unsure'; continue; }
            if (said.status === 'offline' || said.status === 'signed-out') { stopped = said.status; break; }
            const waiting = member(id).waiting.filter((w) => w.id !== send.id);
            if (said.status === 'sent') {
              sent.push({ send, answer: said.answer });
              change(id, { waiting });
            } else {
              const no: Refused = { send, reason: said.reason, refusedAt: Date.now() };
              refused.push(no);
              change(id, { waiting, refused: [...member(id).refused, no] });
            }
          }
          return { sent, refused, stopped, waiting: member(id).waiting.length };
        },
        start() {
          const go = () => void sender.flush();
          go();
          window.addEventListener('online', go);
          return () => window.removeEventListener('online', go);
        },
      };
      return sender;
    },
  };
  return kit;
}
