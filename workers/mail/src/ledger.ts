/**
 * MAIL-FALLBACK: one small Durable Object (SQLite, on the Workers Free plan) keeps what has to be counted exactly:
 *   - each hook request by its webhook-id, so one request sends at most one email even if it arrives twice;
 *   - how many emails Brevo took today (UTC), because Brevo never says "limit reached": past its daily allowance it
 *     queues the email for later, and a code that comes tomorrow is no use;
 *   - whether today's "Brevo took over" alert has gone.
 * Nothing personal is kept: an id from Supabase, a state, a day and counts. Rows older than two days are deleted.
 */
export type Claim = 'new' | 'retry' | 'done' | 'busy';
export type Outcome = 'sent' | 'not_sent' | 'unknown';
export type Provider = 'resend' | 'brevo';

export interface Ledger {
  /** new/retry: go ahead and send. done: this request already has its email (or may have): send nothing. busy: the same request is being sent right now. */
  claim(id: string, nowMs: number): Promise<Claim>;
  finish(id: string, outcome: Outcome, provider: Provider | null): Promise<void>;
  /** Takes one of Brevo's emails for `day`; false when `limit` are already taken. */
  reserveBrevo(day: string, limit: number): Promise<boolean>;
  /** Gives back a reserved email that Brevo certainly didn't send. */
  releaseBrevo(day: string): Promise<void>;
  /** True the first time it's asked for `day`, false after. */
  alertOnce(day: string): Promise<boolean>;
  /** Today's counts, for the alert: emails by provider, and requests not certainly sent (refused or unclear). */
  counts(day: string): Promise<Record<'resend' | 'brevo' | 'failed', number>>;
}

/** The part of Durable Objects' `storage.sql` used here. */
export interface Sql {
  exec(query: string, ...bindings: (string | number | null)[]): { toArray(): Record<string, unknown>[] };
}

/** A request still marked "sending" after this long was cut off mid-send: nobody knows if it went, so it's done. */
const STUCK_MS = 30_000;
const KEEP_MS = 2 * 24 * 60 * 60 * 1000;

export class LedgerLogic implements Ledger {
  constructor(private readonly sql: Sql) {
    sql.exec(`create table if not exists requests (id text primary key, state text not null, provider text, at integer not null, day text not null)`);
    sql.exec(`create table if not exists brevo (day text primary key, taken integer not null)`);
    sql.exec(`create table if not exists alerts (day text primary key)`);
  }

  async claim(id: string, nowMs: number): Promise<Claim> {
    this.sql.exec(`delete from requests where at < ?`, nowMs - KEEP_MS);
    const day = new Date(nowMs).toISOString().slice(0, 10);
    const [row] = this.sql.exec(`select state, at from requests where id = ?`, id).toArray();
    if (!row) {
      this.sql.exec(`insert into requests (id, state, at, day) values (?, 'sending', ?, ?)`, id, nowMs, day);
      return 'new';
    }
    if (row.state === 'not_sent') {
      this.sql.exec(`update requests set state = 'sending', at = ? where id = ?`, nowMs, id);
      return 'retry';
    }
    if (row.state === 'sending') {
      if (nowMs - Number(row.at) < STUCK_MS) return 'busy';
      this.sql.exec(`update requests set state = 'unknown' where id = ?`, id);
    }
    return 'done';
  }

  async finish(id: string, outcome: Outcome, provider: Provider | null): Promise<void> {
    this.sql.exec(`update requests set state = ?, provider = ? where id = ?`, outcome, provider, id);
  }

  async reserveBrevo(day: string, limit: number): Promise<boolean> {
    const [row] = this.sql.exec(`select taken from brevo where day = ?`, day).toArray();
    const taken = row ? Number(row.taken) : 0;
    if (taken >= limit) return false;
    this.sql.exec(`insert into brevo (day, taken) values (?, 1) on conflict (day) do update set taken = taken + 1`, day);
    this.sql.exec(`delete from brevo where day < ?`, dayBefore(day));
    return true;
  }

  async releaseBrevo(day: string): Promise<void> {
    this.sql.exec(`update brevo set taken = max(taken - 1, 0) where day = ?`, day);
  }

  async alertOnce(day: string): Promise<boolean> {
    const [row] = this.sql.exec(`select day from alerts where day = ?`, day).toArray();
    if (row) return false;
    this.sql.exec(`insert into alerts (day) values (?)`, day);
    this.sql.exec(`delete from alerts where day < ?`, dayBefore(day));
    return true;
  }

  async counts(day: string): Promise<Record<'resend' | 'brevo' | 'failed', number>> {
    const rows = this.sql.exec(
      `select case when state = 'sent' then provider else 'failed' end as k, count(*) as n from requests where day = ? and state in ('sent', 'not_sent', 'unknown') group by k`, day,
    ).toArray();
    const n = (k: string) => Number(rows.find((row) => row.k === k)?.n ?? 0);
    return { resend: n('resend'), brevo: n('brevo'), failed: n('failed') };
  }
}

function dayBefore(day: string): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
}

type Op =
  | { op: 'claim'; id: string; nowMs: number }
  | { op: 'finish'; id: string; outcome: Outcome; provider: Provider | null }
  | { op: 'reserveBrevo'; day: string; limit: number }
  | { op: 'releaseBrevo'; day: string }
  | { op: 'alertOnce'; day: string }
  | { op: 'counts'; day: string };

/** The Durable Object. One instance ("ledger") for the whole Worker; it runs one request at a time. */
export class MailLedger {
  private readonly logic: LedgerLogic;
  constructor(state: { storage: { sql: Sql } }) {
    this.logic = new LedgerLogic(state.storage.sql);
  }

  async fetch(request: Request): Promise<Response> {
    const body = (await request.json()) as Op;
    const l = this.logic;
    switch (body.op) {
      case 'claim': return Response.json(await l.claim(body.id, body.nowMs));
      case 'finish': await l.finish(body.id, body.outcome, body.provider); return Response.json(null);
      case 'reserveBrevo': return Response.json(await l.reserveBrevo(body.day, body.limit));
      case 'releaseBrevo': await l.releaseBrevo(body.day); return Response.json(null);
      case 'alertOnce': return Response.json(await l.alertOnce(body.day));
      case 'counts': return Response.json(await l.counts(body.day));
      default: return new Response(null, { status: 400 });
    }
  }
}

export type LedgerNamespace = {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(url: string, init: RequestInit): Promise<Response> };
};

/** The Worker's view of the Durable Object. */
export function ledgerFrom(namespace: LedgerNamespace): Ledger {
  const stub = namespace.get(namespace.idFromName('ledger'));
  const call = async <T>(op: Op): Promise<T> => {
    const response = await stub.fetch('https://ledger/', { method: 'POST', body: JSON.stringify(op), headers: { 'Content-Type': 'application/json' } });
    if (!response.ok) throw new Error(`ledger ${op.op} ${response.status}`);
    return (await response.json()) as T;
  };
  return {
    claim: (id, nowMs) => call({ op: 'claim', id, nowMs }),
    finish: (id, outcome, provider) => call({ op: 'finish', id, outcome, provider }),
    reserveBrevo: (day, limit) => call({ op: 'reserveBrevo', day, limit }),
    releaseBrevo: (day) => call({ op: 'releaseBrevo', day }),
    alertOnce: (day) => call({ op: 'alertOnce', day }),
    counts: (day) => call({ op: 'counts', day }),
  };
}
