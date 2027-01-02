// F-13 (#266): regression tests for the old-app-against-new-schema check (scripts/schema-compat).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readContract, selectColumns } from '../schema-compat/app-contract.mjs';
import { applyAllowList, compare } from '../schema-compat/check.mjs';

const fn = (name, args, defaults = 0, callable = true) => ({ name, args, nargs: args.length, defaults, callable });
const cols = (names, grant = { select: true, insert: true, update: true }) => Object.fromEntries(names.map((n) => [n, { ...grant }]));
const healthy = () => ({
  functions: [fn('join_space', ['p_code']), fn('set_task_done', ['p_task', 'p_day', 'p_done', 'p_mutation', 'p_ticked_at'], 2), fn('my_day', [])],
  relations: [
    { name: 'goals', columns: cols(['id', 'title', 'why', 'space_id', 'position']) },
    { name: 'tasks', columns: cols(['id', 'title', 'goal_id']) },
    { name: 'profiles', columns: cols(['id', 'first_name']) },
  ],
});
const contract = () => readContract('scripts/testing/fixtures/f13-app');
const problems = (catalog) => compare(contract(), catalog).map((p) => `${p.kind} ${p.name}: ${p.problem}`);

test('F-13: reads RPC arguments and table columns from app source, tests and storage left out', () => {
  const c = contract();
  assert.deepEqual(c.rpcs.map((r) => [r.name, r.args]), [['join_space', ['p_code']], ['set_task_done', ['p_task', 'p_day', 'p_done']], ['my_day', []]]);
  const t = Object.fromEntries(c.tables.map((u) => [u.name, u.columns]));
  assert.deepEqual(Object.keys(t).sort(), ['goals', 'profiles', 'tasks']);
  assert.deepEqual(t.goals.select, ['id', 'position', 'space_id', 'title', 'why']);
  assert.deepEqual(t.tasks, { select: ['id'], insert: ['goal_id', 'title'], update: [] });
  assert.deepEqual(t.profiles, { select: ['id'], insert: [], update: ['first_name'] });
  assert.deepEqual(selectColumns('a, b:c, d(e, f), *, g::text, h->>i, count'), ['a', 'c', 'g', 'h']);
});

test('F-13: a select that depends on a switch counts the columns of both sides', () => {
  const goals = readContract('src/lib').tables.filter((t) => t.name === 'goals' || t.name === 'tasks').flatMap((t) => t.columns.select);
  for (const column of ['why', 'target_auto', 'effective_to', 'for_days']) assert.ok(goals.includes(column), column);
});

test('F-13: a schema that still serves the old app passes, extra optional arguments and new columns included', () => {
  const catalog = healthy();
  catalog.functions[0] = fn('join_space', ['p_code', 'p_source'], 1);
  catalog.relations[0].columns.added_later = { select: true, insert: true, update: true };
  assert.deepEqual(problems(catalog), []);
});

test('F-13: a dropped RPC, a lost argument, a new required argument and a revoked execute each fail', () => {
  let catalog = healthy();
  catalog.functions = catalog.functions.filter((f) => f.name !== 'my_day');
  assert.deepEqual(problems(catalog), ['rpc my_day: function is gone']);
  catalog = healthy();
  catalog.functions[0] = fn('join_space', ['p_invite']);
  assert.deepEqual(problems(catalog), ['rpc join_space: no longer takes p_code']);
  catalog = healthy();
  catalog.functions[1] = fn('set_task_done', ['p_task', 'p_day', 'p_done', 'p_space'], 0);
  assert.deepEqual(problems(catalog), ["rpc set_task_done: now needs p_space, which the app doesn't send"]);
  catalog = healthy();
  catalog.functions[2] = fn('my_day', [], 0, false);
  assert.deepEqual(problems(catalog), ['rpc my_day: anon and authenticated can no longer execute it']);
});

test('F-13: a dropped table, a dropped or renamed column and a revoked column grant each fail', () => {
  let catalog = healthy();
  catalog.relations = catalog.relations.filter((r) => r.name !== 'tasks');
  assert.deepEqual(problems(catalog), ['table tasks: table or view is gone']);
  catalog = healthy();
  delete catalog.relations[0].columns.why;
  assert.deepEqual(problems(catalog), ['table goals: column why is gone']);
  catalog = healthy();
  catalog.relations[2].columns.first_name.update = false;
  assert.deepEqual(problems(catalog), ['table profiles: column first_name can no longer be updated by anon or authenticated']);
});

test('F-13: a deliberate contract step listed with its reason is reported, not failed', () => {
  const catalog = healthy();
  catalog.functions = catalog.functions.filter((f) => f.name !== 'my_day');
  delete catalog.relations[0].columns.why;
  const { failures, allowed } = applyAllowList(compare(contract(), catalog), [{ kind: 'rpc', name: 'my_day', reason: 'replaced by my_day(p_space) two releases ago' }]);
  assert.deepEqual(failures.map((f) => f.name), ['goals']);
  assert.deepEqual(allowed.map((a) => [a.name, a.reason]), [['my_day', 'replaced by my_day(p_space) two releases ago']]);
});
