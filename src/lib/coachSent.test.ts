import { afterEach, expect, it, vi } from 'vitest';

vi.mock('./auth', () => ({ accessToken: async () => 'token', freshAccessToken: async () => null }));
vi.mock('./supabase', () => ({ supabase: () => ({}) }));
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it('COACH: the message that leaves the phone, byte for byte', async () => {
  vi.stubEnv('VITE_COACH_URL', 'https://coach.test');
  const sent = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => new Response(JSON.stringify({ session_id: 'c1', said: 'x', reply: { kind: 'ask', say: 'When?', choices: [] }, turns_left: 7 })));
  vi.stubGlobal('fetch', sent);
  const { createElement, useContext } = await import('react');
  const { renderToString } = await import('react-dom/server');
  const { CoachApiContext } = await import('./coach');
  let ask!: import('./coach').CoachApi['ask'];
  renderToString(createElement(() => { ask = useContext(CoachApiContext).ask; return null; }));
  await ask({ spaceId: 's1', sessionId: null, turnId: 't1', month: '2027-01-01', areas: ['study'], goalIds: ['g1'], text: 'I want to read' });
  const [url, init] = sent.mock.calls[0]!;
  expect(url).toBe('https://coach.test/v1/turn');
  expect(init.body).toBe('{"space":"s1","session":null,"turn":"t1","month":"2027-01-01","areas":["study"],"goals":["g1"],"text":"I want to read"}');
  // The lines they left in go with it. Lost once in a merge: the screen said they went, and they didn't.
  await ask({ spaceId: 's1', sessionId: null, turnId: 't1', month: '2027-01-01', areas: [], goalIds: ['g1'], past: ['P'], sums: ['S'], text: 'x' });
  expect(sent.mock.calls[1]![1].body).toBe('{"space":"s1","session":null,"turn":"t1","month":"2027-01-01","areas":[],"goals":["g1"],"past":["P"],"sums":["S"],"text":"x"}');
  expect(init.headers).toEqual({ 'Content-Type': 'application/json', Authorization: 'Bearer token' });
});
