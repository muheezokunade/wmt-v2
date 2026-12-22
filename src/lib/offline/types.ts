import type { JournalEntry } from '../journal';

/**
 * OFFLINE-1: what the phone's store offers. This file is the agreement between the store (offline-store) and the
 * screens (offline-open); nothing here runs. Everything is behind VITE_OFFLINE, off by default.
 *
 * The rules the store keeps:
 * - Each member has a database of their own on the phone, so no read can return another member's data. Inside it,
 *   everything belongs to one Space, except what is the member's alone (their profile).
 * - A tick or entry, and its waiting send, are written together or not at all.
 * - Nothing leaves the phone's queue until the server has taken it or refused it. Refusals are kept until dismissed.
 * - What the member did always comes before saved copies of server data: if the phone is full, copies go first.
 *
 * Times: `...At` fields are milliseconds on this phone's clock (Date.now()); `day` is the member's day, 'YYYY-MM-DD'.
 */

// What waits to be sent ----------------------------------------------------------------------------------------------

type SendBase = {
  /** Names this one change for good. The server uses it to ignore a repeat (a tick's mutation id, an entry's client id). */
  id: string;
  /** null: a tick queued before the store existed, which didn't note its Space. It still sends, and shows in every Space. */
  spaceId: string | null;
  day: string;
  /** When the member did it. */
  madeAt: number;
  /** How often it was tried and got an answer that was neither yes nor no. */
  attempts: number;
  /** Only in what waiting() returns: this one isn't on the phone (see Kept), so it goes if the page closes first. */
  inMemory?: true;
};

export type TickSend = SendBase & { kind: 'tick'; taskId: string; done: boolean };
export type EntrySend = SendBase & { kind: 'entry'; spaceId: string; entry: JournalEntry };
export type Send = TickSend | EntrySend;

/**
 * The database's own word for it, as in ticks.ts and journal.ts. Two are ours, for work that was never sent:
 * 'too_old' (a tick made over 14 days ago) and 'replaced' (claimed, but the member had already closed that day again).
 */
export type RefusedReason =
  | 'day_locked'
  | 'day_not_started'
  | 'task_not_on_day'
  | 'ticking_blocked'
  | 'space_paused'
  | 'not_allowed'
  | 'day_out_of_range'
  | 'wrong_file'
  | 'too_old'
  | 'replaced';

/** Kept, with what the member wrote, until dismissRefused(). A tick here no longer shows as done. */
export type Refused = { send: Send; reason: RefusedReason; refusedAt: number };

// Writing ------------------------------------------------------------------------------------------------------------

/**
 * Where a tick or entry was put. 'memory' means it goes when this page closes unless it is sent first, so say so:
 * - 'full': the phone has no room, even after saved copies were removed.
 * - 'blocked': this browser doesn't let the app store anything (some private windows).
 * - 'asked': the caller asked for it (a shared phone).
 */
export type Kept = { on: 'phone' } | { on: 'memory'; why: 'full' | 'blocked' | 'asked' };

export type Added<S extends Send = Send> = { send: S; kept: Kept };

export type AddOptions = {
  /** 'memory': never write it to the phone. For journal text on a phone that is marked as shared. Default 'phone'. */
  keep?: 'phone' | 'memory';
  now?: Date;
};

/** A tap, as it was the moment it was made (madeTick in oldQueues.ts). `onPhone`: written down already, in that moment. */
export type MadeTick = { send: TickSend; onPhone: boolean };

// Saved copies of server data ----------------------------------------------------------------------------------------

/**
 * A copy of something the server said, to show with no connection. The store doesn't look inside. Never a tick or an
 * entry: those have their own functions. `readAt` is when the *request started*, not when the answer came: a tick sent
 * in between isn't in the answer, and ticksFor() uses this to put it back.
 */
export type SavedCopy<T> = { value: T; readAt: number };

// The store ----------------------------------------------------------------------------------------------------------

export type StoreEvent =
  /** Something changed, here or in another tab: read again what you show. */
  | { type: 'changed' }
  /** The server took this one. `answer` is what it said (an entry's gratitude streak; a tick's {day, done, total, pct}). */
  | { type: 'sent'; send: Send; answer: unknown }
  | { type: 'refused'; refused: Refused }
  /** This member's data was removed from the phone (here or in another tab). The store can't be used any more. */
  | { type: 'cleared' };

/** An entry written before the store existed. It never said whose it is, so it shows no text until claimed. */
export type Unclaimed = { id: string; spaceId: string; day: string };

export interface MemberStore {
  readonly memberId: string;

  // The member's own work
  /** `made`: this tap was written down before the store was there (Today does). Without it, that happens here, before anything is waited for. */
  addTick(spaceId: string, tick: { taskId: string; day: string; done: boolean }, options?: AddOptions & { made?: MadeTick }): Promise<Added<TickSend>>;
  /** One entry per Space and day: a later one replaces it, even while the earlier one is being sent. */
  addEntry(entry: Omit<JournalEntry, 'client_id'> & { client_id?: string }, options?: AddOptions): Promise<Added<EntrySend>>;

  /**
   * What the member ticked, newest tap per action, to lay over a day read from the server: everything waiting, and what
   * was sent since the read. Pass the read's `readAt`; without it, only what is waiting.
   */
  ticksFor(spaceId: string, day: string, readAt?: number): Promise<Map<string, boolean>>;
  /** Closed on this phone, sent or not. False only means this phone doesn't know. */
  isClosed(spaceId: string, day: string): Promise<boolean>;

  // What's waiting (OFFLINE-3), and what to warn about before signing out (OFFLINE-5)
  /** Everything not yet sent, in the order it will go. All Spaces, unless one is named. */
  waiting(spaceId?: string): Promise<Send[]>;
  refused(spaceId?: string): Promise<Refused[]>;
  dismissRefused(id: string): Promise<void>;
  unclaimed(): Promise<Unclaimed[]>;
  /** "Yes, it's mine": it joins this member's queue. */
  claim(id: string): Promise<void>;
  /** "Not mine": removed from the phone. */
  discardUnclaimed(id: string): Promise<void>;

  // Saved copies (OFFLINE-2). spaceId null: the member's own, such as the profile.
  /** False: not saved (full or blocked). Nothing to tell the member. Only an older `readAt` is ignored; the same one replaces. */
  saveCopy<T>(spaceId: string | null, name: string, value: T, readAt: number): Promise<boolean>;
  copy<T>(spaceId: string | null, name: string): Promise<SavedCopy<T> | null>;
  removeCopy(spaceId: string | null, name: string): Promise<void>;

  /** Calls back on every change, in this tab or another. Returns an unsubscribe. */
  subscribe(listener: (event: StoreEvent) => void): () => void;

  /**
   * Removes everything of this member's from the phone, what is waiting included. Ask first if waiting() isn't empty.
   * Rejects if the phone didn't confirm it. Safe to run again, also after it was cut off or on a closed store.
   */
  clear(): Promise<void>;
  /** Lets go of the database. What is stored stays. */
  close(): void;
}

/** Opens the member's store and brings over what the old queues hold. Never throws: with no storage it runs in memory. */
export type OpenStore = (memberId: string) => Promise<MemberStore>;

// Sending ------------------------------------------------------------------------------------------------------------

/** What came of one try. Only 'sent' and 'refused' take it off the queue. */
export type Outcome =
  | { status: 'sent'; answer?: unknown }
  | { status: 'refused'; reason: RefusedReason }
  /** No answer. Stop: the rest would fare no better. */
  | { status: 'offline' }
  /** This member isn't the one signed in, or the sign-in can't be refreshed. Stop. */
  | { status: 'signed-out' }
  /** The server answered, but with neither yes nor no. This one waits; the others go on. */
  | { status: 'unsure'; message: string };

/** Sends one change for one member. Must refuse ('signed-out') when anyone else is signed in. */
export type Transport = (memberId: string, send: Send, signal: AbortSignal) => Promise<Outcome>;

export type FlushReport = {
  sent: Array<{ send: Send; answer: unknown }>;
  refused: Refused[];
  /** Why it stopped before the end, if it did. */
  stopped: 'offline' | 'signed-out' | 'unsure' | null;
  /** Still on the phone afterwards. */
  waiting: number;
};

export interface Sender {
  /** Sends everything waiting, in order. With two tabs open, one sends at a time and each send goes once. */
  flush(): Promise<FlushReport>;
  /** Flushes now, when the connection returns and when the app is shown again, and retries while it is open. */
  start(): () => void;
}
