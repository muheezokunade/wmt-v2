// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { reportText } from '../../../src/lib/coachReport';
import type { CoachReply } from '../../../src/lib/coachShape';
import { handle, type Env } from './index';

// COACH-REPORT: "This answer isn't right". No model is ever asked, and calls being off changes nothing.
const id = (n: number) => `c0ac0000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const env: Env = { SUPABASE_URL: 'https://db.test', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_KEY: 'service', ALLOWED_ORIGINS: 'https://app.test', SENTRY_ENVIRONMENT: 'production' };
const reply: CoachReply = { kind: 'ask', say: 'When are you free? Write to me at coach@example.test', choices: ['On the bus', 'At night'] };
const TEXT = 'When are you free? Write to me at [left out]\nQuick answers: On the bus / At night';
const asked = { space: id(1), turn: id(2), reason: 'wrong', line: null as string | null, answer: null as string | null, version: 'abc123' };
const send = (over: Record<string, unknown> = {}, token: string | null = 'good') => handle(new Request('https://coach.test/v1/report', {
  method: 'POST', headers: { Origin: 'https://app.test', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ ...asked, ...over }) }), env);
const body = async (r: Response) => [r.status, await r.json()] as const;

let calls: Array<{ name: string; args: Record<string, unknown> }>;
let database: Record<string, () => unknown>;
let logged: string[];
beforeEach(() => {
  calls = [];
  logged = [];
  database = { coach_report_answer: () => ({ reply }), coach_report_save: () => ({ sent: true }) };
  vi.spyOn(console, 'error').mockImplementation((line: string) => void logged.push(String(line)));
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    if (url.endsWith('/auth/v1/user')) return new Response(JSON.stringify({ id: id(7) }), { status: (init.headers as Record<string, string>).Authorization === 'Bearer good' ? 200 : 401 });
    const name = url.split('/rpc/')[1]!;
    calls.push({ name, args: JSON.parse(String(init.body)) as Record<string, unknown> });
    const answer = database[name]!();
    return answer instanceof Response ? answer : new Response(JSON.stringify(answer));
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('without the tick: the reason and nothing of the answer, not even a look at it', async () => {
  expect(await body(await send())).toEqual([200, { result: 'sent' }]);
  expect(calls).toEqual([{ name: 'coach_report_save', args: { p_user: id(7), p_space: id(1), p_turn: id(2), p_reason: 'wrong', p_line: null, p_answer: null, p_version: 'abc123' } }]);
});

it('with the tick: the text they saw, when it is the coach’s own answer', async () => {
  expect(reportText(reply)).toBe(TEXT);
  expect((await send({ answer: TEXT })).status).toBe(200);
  expect(calls.map((c) => c.name)).toEqual(['coach_report_answer', 'coach_report_save']);
  expect(calls[1]!.args.p_answer).toBe(TEXT);
});

it.each(['Words the coach never said', '', `${TEXT} and more`])('made-up words for the coach are refused: “%s”', async (answer) => {
  expect(await body(await send({ answer }))).toEqual([409, { error: 'changed' }]);
  expect(calls.map((c) => c.name)).toEqual(['coach_report_answer']);
});

it('their line is cleaned again here', async () => {
  await send({ line: 'It was long, because I’m on my period' });
  expect(calls[0]!.args.p_line).toBe('It was long');
  await send({ line: 'I’m on my period' });
  expect(calls[1]!.args.p_line).toBeNull();
});

it.each([['distress', 'I don’t want to be here any more'], ['minor', 'I’m 15']])('%s: answered before the sign-in, and nothing kept', async (result, line) => {
  expect(await body(await send({ line }, null))).toEqual([200, { result }]);
  expect(calls).toEqual([]);
});

it('no sign-in, or a bad one: nothing', async () => {
  expect((await send({}, null)).status).toBe(401);
  expect((await send({}, 'bad')).status).toBe(401);
  expect(calls).toEqual([]);
});

it('refuses anything malformed', async () => {
  for (const over of [{ space: 'x' }, { turn: null }, { reason: 'rude' }, { line: 5 }, { line: 'x'.repeat(201) }, { answer: 5 }, { version: '' }, { version: 'a b' }]) expect((await send(over)).status).toBe(400);
  for (const raw of ['{', 'null', '5', '[]']) expect((await handle(new Request('https://coach.test/v1/report', { method: 'POST', body: raw }), env)).status).toBe(400);
  expect((await handle(new Request('https://coach.test/v1/report', { method: 'POST', body: 'x'.repeat(13_000) }), env)).status).toBe(413);
  expect(calls).toEqual([]);
});

it.each([['today', 429], ['gone', 409]])('the database says “%s”', async (error, status) => {
  database.coach_report_save = () => ({ error });
  expect(await body(await send())).toEqual([status, { error }]);
});

it('the answer is gone, or the database is down: nothing is saved', async () => {
  database.coach_report_answer = () => ({ error: 'gone' });
  expect(await body(await send({ answer: TEXT }))).toEqual([409, { error: 'gone' }]);
  database.coach_report_answer = () => new Response('{}', { status: 500 });
  expect(await body(await send({ answer: TEXT }))).toEqual([502, { error: 'server' }]);
  expect(calls.some((c) => c.name === 'coach_report_save')).toBe(false);
});

it('no words in the logs, even when saving fails', async () => {
  database.coach_report_save = () => new Response('{}', { status: 500 });
  expect((await send({ line: 'Secret words', answer: TEXT })).status).toBe(502);
  expect(logged.join()).toContain('coach_report_save 500');
  expect(logged.join()).not.toMatch(/Secret|When are you free/);
});
