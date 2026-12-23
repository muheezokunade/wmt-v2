// @vitest-environment node
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { handleSendEmail, LIMIT_MESSAGE, ROUTE, type Env } from './index';
import { LedgerLogic, type Sql } from './ledger';
import type { Deps } from './deps';
import { sign } from './signature';
import { TEMPLATES } from './templates';
import { templatesSource } from '../make-templates.mjs';

// Made-up values only: no real keys and no real addresses. Built from parts so no scanner reads them as a key.
const SECRET = 'v1,' + 'whsec_' + btoa('made-up test secret, not a key');
const OTHER_SECRET = 'v1,' + 'whsec_' + btoa('a different made-up secret');
const env = (over: Partial<Env> = {}): Env => ({
  SEND_EMAIL_HOOK_SECRET: SECRET,
  RESEND_API_KEY: 'resend-made-up',
  BREVO_API_KEY: 'brevo-made-up',
  BREVO_ON: 'true',
  BREVO_DAILY_LIMIT: '290',
  MAIL_FROM_NAME: 'WMT',
  MAIL_FROM_EMAIL: 'no-reply@send.example.test',
  LEDGER: { idFromName: () => null, get: () => ({ fetch: async () => new Response(null, { status: 500 }) }) },
  ...over,
});

/** The ledger's real SQL, on Node's own SQLite. */
function sqliteLedger() {
  const db = new DatabaseSync(':memory:');
  // Like Durable Objects' sql.exec, the statement runs at once, whether or not its rows are read.
  const sql: Sql = { exec: (query, ...bindings) => { const rows = db.prepare(query).all(...bindings) as Record<string, unknown>[]; return { toArray: () => rows }; } };
  return { ledger: new LedgerLogic(sql), db };
}

type Reply = Response | 'hang' | 'network';
type Service = { calls: { body: Record<string, unknown>; headers: Headers }[]; next: () => Reply };

/** Stand-ins for Resend and Brevo. `hang` never answers until the caller gives up. */
function services(resend: () => Reply, brevo: () => Reply = () => Response.json({ messageId: '<made-up@relay>' }, { status: 201 })) {
  const r: Service = { calls: [], next: resend };
  const b: Service = { calls: [], next: brevo };
  const fetch = (url: string, init: RequestInit) => {
    const service = url.startsWith('https://api.resend.com/') ? r : url.startsWith('https://api.brevo.com/') ? b : null;
    if (!service) return Promise.reject(new Error('unexpected host'));
    service.calls.push({ body: JSON.parse(String(init.body)) as Record<string, unknown>, headers: new Headers(init.headers) });
    const reply = service.next();
    if (reply === 'network') return Promise.reject(new TypeError('fetch failed'));
    if (reply === 'hang') {
      return new Promise<Response>((_, reject) => {
        init.signal?.addEventListener('abort', () => reject(Object.assign(new Error('timed out'), { name: 'TimeoutError' })));
      });
    }
    return Promise.resolve(reply);
  };
  return { r, b, fetch };
}

const resendOk = () => Response.json({ id: 'made-up' });
const resendSays = (status: number, name: string) => () => Response.json({ statusCode: status, name, message: 'whatever it says' }, { status });

function harness(fetch: Deps['fetch'], ledger = sqliteLedger().ledger) {
  const alerts: { message: string; day: string }[] = [];
  const pending: Promise<unknown>[] = [];
  const deps: Deps = { fetch, now: () => Date.now(), ledger, later: (work) => { pending.push(work); }, alert: (message, day) => { alerts.push({ message, day }); } };
  return { deps, alerts, settle: () => Promise.all(pending), ledger };
}

let counter = 0;
async function hookRequest(opts: { id?: string; email?: string; token?: string; type?: string; secret?: string; timestamp?: number } = {}) {
  const id = opts.id ?? `msg_made_up_${(counter += 1)}`;
  const timestamp = String(opts.timestamp ?? Math.floor(Date.now() / 1000));
  const body = JSON.stringify({
    user: { email: opts.email ?? 'person@example.test' },
    email_data: { token: opts.token ?? '12345678', email_action_type: opts.type ?? 'magiclink', token_hash: 'x', redirect_to: '', site_url: '' },
  });
  return new Request(`https://mail.example.test${ROUTE}`, {
    method: 'POST',
    body,
    headers: { 'webhook-id': id, 'webhook-timestamp': timestamp, 'webhook-signature': await sign(opts.secret ?? SECRET, id, timestamp, body), 'Content-Type': 'application/json' },
  });
}

describe('MAIL-FALLBACK: who may call it', () => {
  it('refuses a bad, missing, old or other-secret signature, and sends nothing', async () => {
    const s = services(resendOk);
    const h = harness(s.fetch);
    const good = await hookRequest();
    const tampered = new Request(good.url, { method: 'POST', headers: good.headers, body: (await good.text()).replace('12345678', '87654321') });
    const unsigned = new Request(good.url, { method: 'POST', body: '{}' });
    const old = await hookRequest({ timestamp: Math.floor(Date.now() / 1000) - 600 });
    const other = await hookRequest({ secret: OTHER_SECRET });
    for (const request of [tampered, unsigned, old, other]) {
      const response = await handleSendEmail(request, env(), h.deps);
      expect(response.status).toBe(401);
    }
    expect(s.r.calls.length + s.b.calls.length).toBe(0);
  });

  it('refuses when the hook secret is missing, and answers other paths and methods with nothing sent', async () => {
    const s = services(resendOk);
    const h = harness(s.fetch);
    expect((await handleSendEmail(await hookRequest(), env({ SEND_EMAIL_HOOK_SECRET: undefined }), h.deps)).status).toBe(401);
    expect((await handleSendEmail(new Request('https://mail.example.test/other', { method: 'POST' }), env(), h.deps)).status).toBe(404);
    expect((await handleSendEmail(new Request(`https://mail.example.test${ROUTE}`), env(), h.deps)).status).toBe(405);
    expect(s.r.calls.length).toBe(0);
  });

  it('sends only the two sign-in emails; anything else is refused, not sent', async () => {
    const s = services(resendOk);
    const h = harness(s.fetch);
    const response = await handleSendEmail(await hookRequest({ type: 'recovery' }), env(), h.deps);
    expect(response.status).toBe(400);
    expect(s.r.calls.length).toBe(0);
  });
});

describe('MAIL-FALLBACK: Resend first', () => {
  it('sends through Resend with our template, the code, and the hook id as the idempotency key', async () => {
    const s = services(resendOk);
    const h = harness(s.fetch);
    const request = await hookRequest({ id: 'msg_one', token: '24680135' });
    const response = await handleSendEmail(request, env(), h.deps);
    expect(response.status).toBe(200);
    expect(s.r.calls).toHaveLength(1);
    expect(s.b.calls).toHaveLength(0);
    const call = s.r.calls[0]!;
    expect(call.headers.get('Idempotency-Key')).toBe('msg_one');
    expect(call.body.subject).toBe(TEMPLATES.code.subject);
    expect(String(call.body.html)).toContain('24680135');
    expect(String(call.body.html)).not.toContain('{{ .Token }}');
  });

  it('uses the sign-up template for a new person', async () => {
    const s = services(resendOk);
    await handleSendEmail(await hookRequest({ type: 'signup' }), env(), harness(s.fetch).deps);
    expect(s.r.calls[0]!.body.subject).toBe(TEMPLATES.signup.subject);
  });

  it('a server error or a dropped line: asks Resend again with the same key, and never Brevo', async () => {
    for (const first of [() => new Response('oops', { status: 500 }), () => 'network' as const]) {
      let n = 0;
      const s = services(() => (n++ === 0 ? first() : resendOk()));
      const response = await handleSendEmail(await hookRequest({ id: 'msg_again' }), env(), harness(s.fetch).deps);
      expect(response.status).toBe(200);
      expect(s.r.calls.map((c) => c.headers.get('Idempotency-Key'))).toEqual(['msg_again', 'msg_again']);
      expect(s.b.calls).toHaveLength(0);
    }
  });

  it('no answer from Resend at all: no second service, an answer inside Supabase\'s 5 seconds, marked unclear', async () => {
    const s = services(() => 'hang');
    const h = harness(s.fetch);
    const started = Date.now();
    const response = await handleSendEmail(await hookRequest(), env(), h.deps);
    expect(Date.now() - started).toBeLessThan(4_500);
    expect(response.status).toBe(200);
    expect(s.r.calls).toHaveLength(2);
    expect(s.b.calls).toHaveLength(0);
    expect((await h.ledger.counts(new Date().toISOString().slice(0, 10))).failed).toBe(1);
  }, 10_000);
});

describe('MAIL-FALLBACK: Brevo when Resend certainly did not send', () => {
  for (const name of ['daily_quota_exceeded', 'monthly_quota_exceeded', 'rate_limit_exceeded']) {
    it(`Resend says ${name}: Brevo sends it, once`, async () => {
      const s = services(resendSays(429, name));
      const h = harness(s.fetch);
      const response = await handleSendEmail(await hookRequest({ token: '11223344' }), env(), h.deps);
      expect(response.status).toBe(200);
      expect(s.r.calls).toHaveLength(1);
      expect(s.b.calls).toHaveLength(1);
      expect(s.b.calls[0]!.headers.get('api-key')).toBe('brevo-made-up');
      expect(String(s.b.calls[0]!.body.htmlContent)).toContain('11223344');
    });
  }

  it('Resend refuses (a 4xx): Brevo sends it', async () => {
    const s = services(resendSays(403, 'invalid_api_key'));
    expect((await handleSendEmail(await hookRequest(), env(), harness(s.fetch).deps)).status).toBe(200);
    expect(s.b.calls).toHaveLength(1);
  });

  it('switched off (BREVO_ON not "true"): Resend only, and the truth when it is used up', async () => {
    const s = services(resendSays(429, 'daily_quota_exceeded'));
    const response = await handleSendEmail(await hookRequest(), env({ BREVO_ON: 'false' }), harness(s.fetch).deps);
    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({ error: { http_code: 429, message: LIMIT_MESSAGE } });
    expect(response.headers.get('retry-after')).toBeNull();
    expect(s.b.calls).toHaveLength(0);
  });

  it('both certainly refuse: the person is told the emails are used up, and the Brevo count is given back', async () => {
    const s = services(resendSays(429, 'daily_quota_exceeded'), () => Response.json({ code: 'unauthorized' }, { status: 401 }));
    const h = harness(s.fetch);
    const response = await handleSendEmail(await hookRequest(), env({ BREVO_DAILY_LIMIT: '1' }), h.deps);
    expect(response.status).toBe(429);
    expect(((await response.json()) as { error: { message: string } }).error.message).toBe(LIMIT_MESSAGE);
    expect(await h.ledger.reserveBrevo(new Date().toISOString().slice(0, 10), 1)).toBe(true);
  });

  it('both down (Resend used up, Brevo not answering): one try each, and no third', async () => {
    const s = services(resendSays(429, 'daily_quota_exceeded'), () => 'hang');
    const response = await handleSendEmail(await hookRequest(), env(), harness(s.fetch).deps);
    // Brevo may have taken it: nobody can know, so no second email and no "used up".
    expect(response.status).toBe(200);
    expect(s.r.calls).toHaveLength(1);
    expect(s.b.calls).toHaveLength(1);
  }, 10_000);

  it('Brevo never says "limit reached", so the Worker stops at its own count and tells the truth', async () => {
    const s = services(resendSays(429, 'daily_quota_exceeded'));
    const h = harness(s.fetch);
    const statuses: number[] = [];
    for (let i = 0; i < 3; i += 1) statuses.push((await handleSendEmail(await hookRequest(), env({ BREVO_DAILY_LIMIT: '2' }), h.deps)).status);
    expect(statuses).toEqual([200, 200, 429]);
    expect(s.b.calls).toHaveLength(2);
  });
});

describe('MAIL-FALLBACK: one request, one email', () => {
  it('the same request again after it was sent: nothing more is sent', async () => {
    const s = services(resendOk);
    const h = harness(s.fetch);
    for (let i = 0; i < 3; i += 1) expect((await handleSendEmail(await hookRequest({ id: 'msg_twice' }), env(), h.deps)).status).toBe(200);
    expect(s.r.calls).toHaveLength(1);
  });

  it('the same request at the same moment: one email', async () => {
    const s = services(resendOk);
    const h = harness(s.fetch);
    const answers = await Promise.all([1, 2, 3].map(async () => handleSendEmail(await hookRequest({ id: 'msg_same_moment' }), env(), h.deps)));
    expect(answers.map((a) => a.status)).toEqual([200, 200, 200]);
    expect(s.r.calls.length + s.b.calls.length).toBe(1);
  });

  it('after an unclear send, the same request is never sent again', async () => {
    let n = 0;
    const s = services(() => (n++ < 2 ? 'hang' : resendOk()));
    const h = harness(s.fetch);
    await handleSendEmail(await hookRequest({ id: 'msg_unclear' }), env(), h.deps);
    await handleSendEmail(await hookRequest({ id: 'msg_unclear' }), env(), h.deps);
    expect(s.r.calls).toHaveLength(2);
    expect(s.b.calls).toHaveLength(0);
  }, 15_000);

  it('after a certain refusal, the same request may try again (nothing went the first time)', async () => {
    let n = 0;
    const s = services(() => (n++ === 0 ? resendSays(429, 'daily_quota_exceeded')() : resendOk()));
    const h = harness(s.fetch);
    expect((await handleSendEmail(await hookRequest({ id: 'msg_retry' }), env({ BREVO_ON: 'false' }), h.deps)).status).toBe(429);
    expect((await handleSendEmail(await hookRequest({ id: 'msg_retry' }), env({ BREVO_ON: 'false' }), h.deps)).status).toBe(200);
    expect(s.r.calls).toHaveLength(2);
  });

  it('without the ledger: Resend only (its own key stops a second email), never Brevo', async () => {
    const s = services(resendSays(429, 'daily_quota_exceeded'));
    const h = harness(s.fetch);
    h.deps.ledger = { claim: () => Promise.reject(new Error('down')) } as unknown as Deps['ledger'];
    const response = await handleSendEmail(await hookRequest(), env(), h.deps);
    expect(response.status).toBe(429);
    expect(s.b.calls).toHaveLength(0);
  });
});

describe('MAIL-FALLBACK: the alert and what is written down', () => {
  it('one alert a day when Brevo takes over, with counts only: never an address or a code', async () => {
    let n = 0;
    const s = services(() => (n++ < 2 ? resendOk() : resendSays(429, 'daily_quota_exceeded')()));
    const h = harness(s.fetch);
    const people = ['aisha.made.up@example.test', 'bilal.made.up@example.test', 'chioma.made.up@example.test', 'dayo.made.up@example.test'];
    const bodies: string[] = [];
    for (const [i, email] of people.entries()) {
      const response = await handleSendEmail(await hookRequest({ email, token: `9000000${i}` }), env(), h.deps);
      bodies.push(await response.text());
    }
    await h.settle();
    expect(h.alerts).toHaveLength(1);
    expect(h.alerts[0]!.message).toMatch(/Brevo took over .*daily_quota_exceeded.*2 by Resend, 1 by Brevo, 0 not sent/);
    const written = [...h.alerts.map((a) => a.message), ...bodies].join('\n');
    for (const [i, email] of people.entries()) {
      expect(written).not.toContain(email);
      expect(written).not.toContain(`9000000${i}`);
    }
  });

  it('keeps no address or code in the ledger', async () => {
    const { ledger, db } = sqliteLedger();
    const s = services(resendSays(429, 'daily_quota_exceeded'));
    await handleSendEmail(await hookRequest({ email: 'kept.made.up@example.test', token: '55667788' }), env(), harness(s.fetch, ledger).deps);
    const everything = JSON.stringify(['requests', 'brevo', 'alerts'].map((t) => db.prepare(`select * from ${t}`).all()));
    expect(everything).not.toContain('kept.made.up');
    expect(everything).not.toContain('55667788');
  });
});

describe('MAIL-FALLBACK: 200 codes in a minute', () => {
  it('every one gets exactly one email: Resend until its allowance is used up, then Brevo', async () => {
    let resendLeft = 100;
    const s = services(() => (resendLeft-- > 0 ? resendOk() : resendSays(429, 'daily_quota_exceeded')()));
    const h = harness(s.fetch);
    const ids = Array.from({ length: 200 }, (_, i) => `msg_crowd_${i}`);
    const answers = await Promise.all(ids.map(async (id, i) => handleSendEmail(await hookRequest({ id, email: `crowd${i}@example.test` }), env(), h.deps)));
    await h.settle();
    expect(answers.every((a) => a.status === 200)).toBe(true);
    expect(s.r.calls).toHaveLength(200);
    expect(s.b.calls).toHaveLength(100);
    const recipients = [...s.b.calls.map((c) => (c.body.to as { email: string }[])[0]!.email)];
    expect(new Set(recipients).size).toBe(100);
    expect(h.alerts).toHaveLength(1);
    const counts = await h.ledger.counts(new Date().toISOString().slice(0, 10));
    expect(counts).toEqual({ resend: 100, brevo: 100, failed: 0 });
  }, 20_000);
});

describe('MAIL-FALLBACK: templates', () => {
  it('are exactly the ones Supabase sends today (run node workers/mail/make-templates.mjs after changing one)', async () => {
    const { readFileSync } = await import('node:fs');
    expect(readFileSync(new URL('./templates.ts', import.meta.url), 'utf8')).toBe(templatesSource());
  });
});
