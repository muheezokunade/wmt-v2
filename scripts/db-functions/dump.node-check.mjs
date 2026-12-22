import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertLocal, render } from './dump.mjs';

const f = (over = {}) => ({ schema: 'public', name: 'my_day', args: 'p_space uuid', body: 'CREATE OR REPLACE FUNCTION public.my_day()\n', roles: ['authenticated'], triggers: [], ...over });

test('a file says who can run the function, what triggers it and where its history is', () => {
  const files = render([f({ triggers: ['t on public.x'] })], [
    { name: '1_a.sql', text: 'create function public.my_day()' }, { name: '2_b.sql', text: 'grant execute on function public.my_day() to authenticated;\nselect public.my_day();' }, { name: '3_c.sql', text: "'public.my_day(uuid)'::regprocedure" }]);
  const text = files['public/my_day.sql'];
  assert.match(text, /Can run it: authenticated\n-- Trigger: t on public\.x\n/);
  assert.match(text, /--   1_a\.sql\n--   3_c\.sql\n\nCREATE/);
  assert.doesNotMatch(text, /2_b/);
  assert.match(text, /my_day\(\);\n$/);
});

test('nobody can run it from outside; two of one name share a file', () => {
  const files = render([f({ args: 'a', roles: [] }), f({ args: 'b' })]);
  assert.deepEqual(Object.keys(files), ['public/my_day.sql']);
  assert.match(files['public/my_day.sql'], /my_day\(a\)\n-- Can run it: only other database functions[\s\S]*my_day\(b\)/);
});

test('only a database on this machine', () => {
  assertLocal('postgresql://postgres:postgres@127.0.0.1:54322/postgres');
  for (const url of ['', 'postgresql://postgres@db.example.supabase.co/postgres', 'postgresql://x@127.0.0.1.example.com/y']) assert.throws(() => assertLocal(url));
});
