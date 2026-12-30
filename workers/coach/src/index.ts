/**
 * The coach Worker (COACH): "Plan with me".
 *
 *   POST /v1/turn    { space, session, turn, month, areas, goals, past, sums, text }  -> 200 { session_id, said, reply, turns_left } or { error }
 *   POST /v1/report  { space, turn, reason, line, answer, version }          -> 200 { result } or { error }  (COACH-REPORT)
 *   GET  /v1/health                                                       -> 200, true or false only
 *
 * The order of a turn matters:
 *   1. Our own list for distress. Before the sign-in, the switches, the limits and the budget, so nothing can stop it.
 *      Then our list for a member who says they're under 18.
 *   2. Emails, numbers, links and anything about excused days come out. If nothing is left, nothing is kept or sent.
 *   3. Who they are, from their own sign-in. If they let us say how past goals went (COACH-PAST), the lines are made again here,
 *      with that same sign-in: only a line they saw, left in, and that is still true goes on. The simulator's sums (GOAL-SIM 3) the
 *      same way, and only while COACH_SIMULATOR is on.
 *   4. The database says yes or no, and sets aside the most the call could cost (coach_turn_begin).
 *   5. The model answers, and our own rules check it (model.ts, check.ts).
 *   6. The real cost and the reply are kept (coach_turn_end).
 * Nothing a member typed, and nothing the coach said, is ever logged, or put in an error.
 */
import { AREAS as FOCUS, LONGEST, type CoachReply } from '../../../src/lib/coachShape';
import { LINE_LONGEST, REPORT_REASONS, reportText } from '../../../src/lib/coachReport';
import { MOST_LINES, pastLines } from '../../../src/lib/coachPast';
import { linesOf, MOST_SUMS, readSums, type Sums } from '../../../src/lib/coachSums';
import { cleaned, distressed, underage } from '../../../src/lib/coachText';
import { COACH_VERSION } from '../../../src/lib/coachWords';
import { isSpaceOrigin } from '../../shared/spaceHost';
import { pretendModel, PRICES, realModel, type Model, type Outcome } from './model';
import { mostFor, type Before } from './prompt';

export interface Env {
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  SUPABASE_SERVICE_KEY?: string;
  ANTHROPIC_API_KEY?: string;
  /** A name in PRICES, or "pretend" (never in production). */
  COACH_MODEL?: string;
  /** GOAL-SIM 3: 'true' lets the simulator's sums go to the model. Anything else: they're never asked for, and never sent. */
  COACH_SIMULATOR?: string;
  ALLOWED_ORIGINS: string;
  ALLOW_PREVIEW_ORIGINS?: string;
  ALLOW_SPACE_ORIGINS?: string;
  SENTRY_DSN?: string;
  SENTRY_ENVIRONMENT?: string;
}

/** The whole turn, the database included. The app waits a little longer (src/lib/coach.ts). */
export const TURN_MS = 20_000;
const DB_MS = 4_000;
const MOST_BYTES = 12_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PREVIEW_ORIGIN = /^https:\/\/[a-z0-9-]+\.wmt-v2\.pages\.dev$/;
const AREAS = new Map<string, string>(FOCUS.map((f) => [f.id, f.label]));

function allowedOrigin(origin: string | null, env: Env): string | null {
  if (!origin) return null;
  if (env.ALLOWED_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean).includes(origin)) return origin;
  if (env.ALLOW_SPACE_ORIGINS === 'true' && isSpaceOrigin(origin)) return origin;
  return env.ALLOW_PREVIEW_ORIGINS === 'true' && PREVIEW_ORIGIN.test(origin) ? origin : null;
}
const cors = (origin: string | null): Record<string, string> => (origin
  ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '86400', Vary: 'Origin' }
  : { Vary: 'Origin' });
const json = (status: number, body: unknown, origin: string | null) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...cors(origin) } });

/** For the logs: a fixed word, never what anyone wrote. */
const note = (event: string, detail: string) => console.error(JSON.stringify({ event, detail }));

async function memberOf(env: Env, token: string): Promise<string | null | 'down'> {
  const response = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, { headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(DB_MS) }).catch(() => null);
  if (!response || response.status >= 500) return 'down';
  if (!response.ok) return null;
  const user = (await response.json().catch(() => null)) as { id?: string } | null;
  return user?.id && UUID.test(user.id) ? user.id : null;
}

/** A database function only the service role may call. Null when it can't be reached or refuses. */
async function rpc<T>(env: Env, name: string, args: Record<string, unknown>): Promise<T | null> {
  const key = env.SUPABASE_SERVICE_KEY ?? '';
  const response = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: key, 'Content-Type': 'application/json', ...(key.startsWith('sb_') ? {} : { Authorization: `Bearer ${key}` }) },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(DB_MS),
  }).catch(() => null);
  if (!response?.ok) {
    note('coach_database', `${name} ${response?.status ?? 'unreachable'}`);
    return null;
  }
  return (await response.json().catch(() => null)) as T | null;
}

/** COACH-PAST: the lines as they are now, asked for as the member. Null when the database can't be reached. */
async function pastOf(env: Env, token: string, space: string): Promise<string[] | null> {
  const rows = await asMember(env, token, 'my_coach_past', space);
  return rows && pastLines(rows.answer);
}
/** GOAL-SIM 3: the simulator's sums as they are now, the same way. */
async function sumsOf(env: Env, token: string, space: string): Promise<Sums | null> {
  const rows = await asMember(env, token, 'my_coach_sums', space);
  return rows && readSums(rows.answer);
}
async function asMember(env: Env, token: string, name: string, space: string): Promise<{ answer: unknown } | null> {
  const response = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: 'POST', headers: { apikey: env.SUPABASE_ANON_KEY, 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ p_space: space }), signal: AbortSignal.timeout(DB_MS),
  }).catch(() => null);
  if (!response?.ok) {
    note('coach_database', `${name} ${response?.status ?? 'unreachable'}`);
    return null;
  }
  return { answer: await response.json().catch(() => null) };
}

/** The model to use, or null when this Worker isn't set up to answer. */
export function modelFor(env: Env): Model | null {
  if (!env.SUPABASE_SERVICE_KEY) return null;
  if (env.COACH_MODEL === 'pretend') return env.SENTRY_ENVIRONMENT === 'production' ? null : pretendModel;
  return env.COACH_MODEL && env.COACH_MODEL in PRICES && env.ANTHROPIC_API_KEY ? realModel(env.COACH_MODEL, env.ANTHROPIC_API_KEY) : null;
}

type Asked = { space: string; session: string | null; turn: string; month: string; areas: string[]; goals: string[]; past: string[]; sums: string[]; text: string };
function read(body: unknown): Asked | null {
  if (typeof body !== 'object' || body === null) return null;
  const b = body as Record<string, unknown>;
  const id = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);
  const list = (v: unknown, most: number) => (Array.isArray(v) && v.length <= most && v.every((x) => typeof x === 'string') ? (v as string[]) : null);
  const areas = list(b.areas, 10);
  const goals = list(b.goals, 20);
  const past = b.past === undefined ? [] : list(b.past, MOST_LINES);
  const sums = b.sums === undefined ? [] : list(b.sums, MOST_SUMS);
  if (!id(b.space) || !id(b.turn) || !(b.session === null || id(b.session)) || typeof b.month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])-01$/.test(b.month)) return null;
  if (!areas || !past || !sums || !goals?.every(id) || typeof b.text !== 'string' || !b.text.trim() || b.text.length > LONGEST) return null;
  return { space: b.space, session: b.session, turn: b.turn, month: b.month, areas: areas.filter((a) => AREAS.has(a)), goals, past, sums, text: b.text };
}

type Begun = { error?: string; again?: boolean; session_id: string; said: string; reply: CoachReply; turns_left: number; actions: number; call: string; areas: string[]; goals: string[]; before: Before };
const STATUS: Record<string, number> = { slow: 429, today: 429, resting: 503, closed: 503, not_agreed: 403, ended: 409 };

async function turn(request: Request, env: Env, origin: string | null, pick: (env: Env) => Model | null): Promise<Response> {
  const started = Date.now();
  const body = await request.text().catch(() => '');
  if (body.length > MOST_BYTES) return json(413, { error: 'too_long' }, origin);
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(body);
  } catch { /* read() says no to null */ }

  // 1. Before anything that could say no.
  const typed = (parsed as { text?: unknown } | null)?.text;
  const session = (parsed as { session?: unknown } | null)?.session;
  if (typeof typed === 'string' && distressed(typed)) {
    return json(200, { session_id: typeof session === 'string' ? session : null, said: '', reply: { kind: 'distress' }, turns_left: 0 }, origin);
  }
  if (typeof typed === 'string' && underage(typed)) return json(200, { session_id: null, said: '', reply: { kind: 'minor' }, turns_left: 0 }, origin);
  const asked = read(parsed);
  if (!asked) return json(400, { error: 'bad_request' }, origin);

  // 2. Private things come out. Nothing left: nothing kept, nothing sent.
  const words = cleaned(asked.text);
  if (!words.text) return json(200, { session_id: asked.session, said: '', reply: { kind: words.private ? 'private' : 'unread' }, turns_left: null }, origin);

  // 3 and 4.
  const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get('Authorization') ?? '')?.[1];
  if (!token) return json(401, { error: 'not_signed_in' }, origin);
  const model = pick(env);
  if (!model) return json(503, { error: 'closed' }, origin);
  const simulator = env.COACH_SIMULATOR === 'true' && asked.sums.length > 0;
  const [user, lines, worked] = await Promise.all([memberOf(env, token), asked.past.length ? pastOf(env, token, asked.space) : Promise.resolve<string[]>([]),
    simulator ? sumsOf(env, token, asked.space) : Promise.resolve<Sums>({ today: '', sums: [] })]);
  if (user === 'down') return json(502, { error: 'server' }, origin);
  if (!user) return json(401, { error: 'not_signed_in' }, origin);

  if (!lines || !worked) return json(502, { error: 'server' }, origin);
  // On the first message they've just read them: if one has changed since, nothing goes and the app shows the new ones. Later on, one that has changed is left out.
  if (!asked.session && asked.past.some((l) => !lines.includes(l))) return json(409, { error: 'past_changed' }, origin);
  const past = lines.filter((l) => asked.past.includes(l));
  // The first message goes with the sums of the goals they ticked for it, and no others.
  const own = simulator ? linesOf(worked, asked.session ? worked.sums.map((s) => s.goal) : asked.goals) : [];
  if (simulator && !asked.session && asked.sums.some((l) => !own.includes(l))) return json(409, { error: 'sums_changed' }, origin);
  const sums = own.filter((l) => asked.sums.includes(l));

  // The most a chat of this length could ever need: eight full messages and replies, twenty titles.
  const most = model.worst({ areas: [...AREAS.values()], goals: Array<string>(20).fill('ẹ'.repeat(130)), said: words.text, left: 0, most: 3, past, sums,
    before: asked.session ? Array<Before[number]>(7).fill({ said: 'ẹ'.repeat(LONGEST), reply: { kind: 'ask', say: 'x'.repeat(3000), choices: [] } }) : [] });
  const begun = await rpc<Begun>(env, 'coach_turn_begin', {
    p_user: user, p_space: asked.space, p_session: asked.session, p_turn: asked.turn, p_month: asked.month, p_areas: asked.areas,
    p_goals: asked.goals, p_said: words.text, p_model: model.name, p_reserve: most,
  });
  if (!begun) return json(502, { error: 'server' }, origin);
  if (begun.error) return json(STATUS[begun.error] ?? 502, { error: begun.error }, origin);
  if (begun.again) return json(200, { session_id: begun.session_id, said: begun.said, reply: begun.reply, turns_left: begun.turns_left }, origin);

  // 5. From here on a call is counted, so whatever happens it is settled.
  let out: Outcome;
  try {
    out = await model.answer({
      areas: begun.areas.map((a) => AREAS.get(a) ?? '').filter(Boolean),
      goals: begun.goals.map((g) => cleaned(g).text).filter((g) => g && !distressed(g)),
      before: begun.before, said: words.text, left: begun.turns_left, most: mostFor(begun.actions), ...(past.length ? { past } : {}), ...(sums.length ? { sums } : {}),
    }, started + TURN_MS - DB_MS);
  } catch {
    out = { reply: null, result: 'failed', cost: null, usage: { input: 0, output: 0, cached: 0 } };
  }

  // 6.
  const settle = {
    p_call: begun.call, p_turn: asked.turn, p_reply: out.reply, p_cost: out.cost, p_result: out.result,
    p_input: out.usage.input, p_output: out.usage.output, p_cached: out.usage.cached, p_ms: Date.now() - started,
  };
  const ended = await rpc<{ error?: string; turns_left?: number }>(env, 'coach_turn_end', settle);
  if (!out.reply) {
    note('coach_no_reply', out.result);
    return json(502, { error: 'server' }, origin);
  }
  if (out.reply.kind === 'stuck') note('coach_stuck', out.result);
  // These are shown even if they couldn't be kept.
  if (out.reply.kind === 'distress' || out.reply.kind === 'minor') return json(200, { session_id: begun.session_id, said: '', reply: out.reply, turns_left: 0 }, origin);
  if (!ended) return json(502, { error: 'server' }, origin);
  if (ended.error) return json(STATUS[ended.error] ?? 502, { error: ended.error }, origin);
  return json(200, { session_id: begun.session_id, said: words.text, reply: out.reply, turns_left: ended.turns_left ?? 0 }, origin);
}

/**
 * COACH-REPORT: "This answer isn't right". No model and no budget, so it works while the coach is resting. `answer` is the text they
 * ticked to send, as their screen showed it: it goes only if it's the same as what we make from their own chat. The day, the reason
 * and their line are kept with it, and the owner never sees who sent it.
 */
async function report(request: Request, env: Env, origin: string | null): Promise<Response> {
  const body = await request.text().catch(() => '');
  if (body.length > MOST_BYTES) return json(413, { error: 'too_long' }, origin);
  let b: Record<string, unknown> = {};
  try {
    b = (JSON.parse(body) ?? {}) as Record<string, unknown>;
  } catch { /* refused below */ }
  // As in a chat: before the sign-in and every switch, and nothing is kept.
  if (typeof b.line === 'string' && distressed(b.line)) return json(200, { result: 'distress' }, origin);
  if (typeof b.line === 'string' && underage(b.line)) return json(200, { result: 'minor' }, origin);
  const { space, turn: about, reason, line, answer, version } = b;
  if (typeof space !== 'string' || !UUID.test(space) || typeof about !== 'string' || !UUID.test(about) || !REPORT_REASONS.some((r) => r.id === reason)
    || !(line === null || (typeof line === 'string' && line.length <= LINE_LONGEST)) || !(answer === null || typeof answer === 'string')
    || typeof version !== 'string' || !/^[\w.-]{1,64}$/.test(version)) return json(400, { error: 'bad_request' }, origin);

  const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get('Authorization') ?? '')?.[1];
  if (!token) return json(401, { error: 'not_signed_in' }, origin);
  const user = await memberOf(env, token);
  if (user === 'down') return json(502, { error: 'server' }, origin);
  if (!user) return json(401, { error: 'not_signed_in' }, origin);

  if (answer !== null) {
    const theirs = await rpc<{ error?: string; reply?: CoachReply }>(env, 'coach_report_answer', { p_user: user, p_space: space, p_turn: about });
    if (!theirs) return json(502, { error: 'server' }, origin);
    if (!theirs.reply) return json(409, { error: 'gone' }, origin);
    if (!answer || reportText(theirs.reply) !== answer) return json(409, { error: 'changed' }, origin);
  }
  const saved = await rpc<{ error?: string }>(env, 'coach_report_save', {
    p_user: user, p_space: space, p_turn: about, p_reason: reason, p_line: line === null ? null : cleaned(line).text || null, p_answer: answer, p_version: version,
  });
  if (!saved) return json(502, { error: 'server' }, origin);
  if (saved.error) return json(saved.error === 'today' ? 429 : 409, { error: saved.error }, origin);
  return json(200, { result: 'sent' }, origin);
}

async function health(env: Env, origin: string | null): Promise<Response> {
  const ready = env.SUPABASE_SERVICE_KEY ? await rpc<{ calls_on: boolean; consent_version: string }>(env, 'coach_ready', {}) : null;
  return json(200, {
    ok: true, service_key: ready !== null, model: Boolean(modelFor(env)), pretend: env.COACH_MODEL === 'pretend',
    calls_on: ready?.calls_on ?? false, version: ready?.consent_version === COACH_VERSION,
  }, origin);
}

export async function handle(request: Request, env: Env, pick = modelFor): Promise<Response> {
  const url = new URL(request.url);
  const origin = allowedOrigin(request.headers.get('Origin'), env);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) });
  if (request.method === 'GET' && url.pathname === '/v1/health') return health(env, origin);
  if (request.method === 'POST' && url.pathname === '/v1/turn') return turn(request, env, origin, pick);
  if (request.method === 'POST' && url.pathname === '/v1/report') return report(request, env, origin);
  return json(404, { error: 'not_found' }, origin);
}

export default { fetch: (request: Request, env: Env) => handle(request, env) };
