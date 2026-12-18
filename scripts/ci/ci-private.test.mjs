// CI-PRIVATE (#27, Reviewer 18 Dec): the repository variable CI_MODE=private switches CI to private mode
// (docs/engineering/ci-private.md). These tests evaluate every CI_MODE condition in .github/workflows/ in both modes:
//   - public mode (CI_MODE unset) behaves exactly as before: every pull request job still runs, nothing is cancelled;
//   - private mode skips a job on a pull request only for the workflows the plan moves to main, and those then run on main;
//   - no money, database or security gate is skipped on a pull request in either mode;
//   - the plan lists every workflow.
// Fails on main before CI-PRIVATE (no plan, no CI_MODE). Runs in `npm test`.
// @vitest-environment node
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import yaml from 'js-yaml';

const root = process.cwd();
const wfDir = join(root, '.github/workflows');
const docPath = join(root, 'docs/engineering/ci-private.md');
const files = readdirSync(wfDir).filter((f) => f.endsWith('.yml')).sort();
const load = (f) => {
  const src = readFileSync(join(wfDir, f), 'utf8');
  return { src, doc: yaml.load(src) };
};

// The workflows private mode moves from pull requests to the merge to main (visual and load checks, no gate).
const MOVED = ['th01-states.yml', 'f01-local.yml'];

// A small evaluator for the part of GitHub's expression language these conditions use: string literals, the
// contexts below, ==, !=, !, &&, || (returning operands, as GitHub does), parentheses and format().
export function evaluate(expr, ctx) {
  const src = expr.replace(/^\$\{\{\s*|\s*\}\}$/g, '');
  const toks = [];
  const re = /\s*(?:('(?:[^']|'')*')|(==|!=|&&|\|\||[()!,])|([A-Za-z_][A-Za-z0-9_.-]*))/y;
  let m;
  while (re.lastIndex < src.length && (m = re.exec(src))) {
    if (m[1] !== undefined) toks.push({ s: m[1].slice(1, -1).replace(/''/g, "'") });
    else if (m[2]) toks.push({ op: m[2] });
    else toks.push({ id: m[3] });
  }
  if (re.lastIndex < src.trimEnd().length) throw new Error(`can't read: ${expr}`);
  let i = 0;
  const peek = () => toks[i];
  const eat = (op) => (peek() && peek().op === op ? (i++, true) : false);
  const truthy = (v) => v !== '' && v !== false && v !== null && v !== undefined && v !== 0;
  const primary = () => {
    const t = toks[i++];
    if (!t) throw new Error(`unexpected end: ${expr}`);
    if (t.s !== undefined) return t.s;
    if (t.op === '(') { const v = or(); if (!eat(')')) throw new Error(`missing ): ${expr}`); return v; }
    if (t.op === '!') return !truthy(primary());
    if (t.id === 'true') return true;
    if (t.id === 'false') return false;
    if (t.id === 'format' && eat('(')) {
      const args = [or()];
      while (eat(',')) args.push(or());
      if (!eat(')')) throw new Error(`missing ): ${expr}`);
      return String(args[0]).replace(/\{(\d+)\}/g, (_, n) => String(args[Number(n) + 1] ?? ''));
    }
    if (t.id) {
      if (!(t.id in ctx)) throw new Error(`unknown context ${t.id} in: ${expr}`);
      return ctx[t.id];
    }
    throw new Error(`unexpected ${JSON.stringify(t)} in: ${expr}`);
  };
  const cmp = () => {
    let v = primary();
    for (;;) {
      if (eat('==')) v = String(v ?? '').toLowerCase() === String(primary() ?? '').toLowerCase();
      else if (eat('!=')) v = String(v ?? '').toLowerCase() !== String(primary() ?? '').toLowerCase();
      else return v;
    }
  };
  const and = () => { let v = cmp(); while (eat('&&')) { const r = cmp(); v = truthy(v) ? r : v; } return v; };
  const or = () => { let v = and(); while (eat('||')) { const r = and(); v = truthy(v) ? v : r; } return v; };
  const v = or();
  if (i !== toks.length) throw new Error(`trailing tokens in: ${expr}`);
  return v;
}
const truthy = (v) => v !== '' && v !== false && v !== null && v !== undefined && v !== 0;

const ctxFor = (mode, event) => ({
  'vars.CI_MODE': mode,
  'github.event_name': event,
  'github.workflow': 'W',
  'github.run_id': '123',
  'github.ref': event === 'pull_request' ? 'refs/pull/7/merge' : 'refs/heads/main',
  'github.event.pull_request.number': event === 'pull_request' ? '7' : '',
});
const triggers = (doc) => {
  const on = doc.on ?? doc[true];
  if (typeof on === 'string') return { [on]: null };
  if (Array.isArray(on)) return Object.fromEntries(on.map((k) => [k, null]));
  return on ?? {};
};
const onlyCtx = (expr, ctx) => {
  try { return { ok: true, v: evaluate(expr, ctx) }; } catch (e) { return { ok: false, e }; }
};

test('CI-PRIVATE: the plan exists and lists every workflow', () => {
  assert.ok(existsSync(docPath), 'docs/engineering/ci-private.md is missing');
  const doc = readFileSync(docPath, 'utf8');
  const missing = files.filter((f) => !doc.includes('`' + f + '`'));
  assert.deepEqual(missing, [], `ci-private.md doesn't list: ${missing.join(', ')}`);
  assert.match(doc, /CI_MODE/);
});

test('CI-PRIVATE: CI_MODE is only ever compared with "private"', () => {
  const uses = [];
  for (const f of files) {
    const { src } = load(f);
    for (const m of src.matchAll(/vars\.CI_MODE(\s*([!=]=)\s*'([^']*)')?/g)) uses.push([f, m[0], m[3]]);
  }
  assert.ok(uses.length > 0, 'no workflow reads vars.CI_MODE yet');
  const bad = uses.filter(([, , v]) => v !== 'private');
  assert.deepEqual(bad, [], 'a CI_MODE use that is not == or != "private"');
});

test('CI-PRIVATE: public mode runs every pull request job, as before', () => {
  for (const f of files) {
    const { doc } = load(f);
    if (!('pull_request' in triggers(doc))) continue;
    for (const [name, job] of Object.entries(doc.jobs ?? {})) {
      if (typeof job.if !== 'string' || !job.if.includes('CI_MODE')) continue;
      const r = onlyCtx(job.if, ctxFor('', 'pull_request'));
      assert.ok(r.ok, `${f} ${name}: ${r.e}`);
      assert.equal(truthy(r.v), true, `${f} ${name} is skipped on a pull request in public mode`);
    }
  }
});

test('CI-PRIVATE: what private mode adds on main is skipped in public mode', () => {
  for (const f of files) {
    const { doc } = load(f);
    for (const [name, job] of Object.entries(doc.jobs ?? {})) {
      if (typeof job.if !== 'string' || !job.if.includes('CI_MODE')) continue;
      const pub = onlyCtx(job.if, ctxFor('', 'push'));
      assert.ok(pub.ok, `${f} ${name}: ${pub.e}`);
      const original = MOVED.includes(f) || f === 'e2e-local.yml';
      if (original) assert.equal(truthy(pub.v), false, `${f} ${name} runs on main in public mode`);
    }
  }
});

test('CI-PRIVATE: private mode skips a pull request job only in the moved workflows, which then run on main', () => {
  const skipped = new Set();
  for (const f of files) {
    const { doc } = load(f);
    const on = triggers(doc);
    for (const [name, job] of Object.entries(doc.jobs ?? {})) {
      if (typeof job.if !== 'string' || !job.if.includes('CI_MODE')) continue;
      if ('pull_request' in on) {
        const pr = onlyCtx(job.if, ctxFor('private', 'pull_request'));
        assert.ok(pr.ok, `${f} ${name}: ${pr.e}`);
        if (!truthy(pr.v)) {
          skipped.add(f);
          assert.ok(MOVED.includes(f), `${f} ${name} is skipped on pull requests in private mode, but it isn't a moved workflow`);
        }
      }
      if (MOVED.includes(f) || f === 'e2e-local.yml') {
        const push = on.push ?? {};
        assert.ok('push' in on && (push?.branches ?? ['main']).includes('main'), `${f} has no run on main`);
        const main = onlyCtx(job.if, ctxFor('private', 'push'));
        assert.ok(main.ok && truthy(main.v), `${f} ${name} doesn't run on main in private mode`);
        if (MOVED.includes(f)) {
          // Same files trigger it on main as on the pull request.
          assert.deepEqual(push.paths, on.pull_request?.paths, `${f}: the main paths differ from the pull request paths`);
        }
      }
    }
  }
  assert.deepEqual([...skipped].sort(), [...MOVED].sort());
});

test('CI-PRIVATE: no money, database or security gate is skipped or cut down on a pull request', () => {
  for (const f of files) {
    if (MOVED.includes(f) || f === 'e2e-local.yml') continue;
    const { doc, src } = load(f);
    for (const [name, job] of Object.entries(doc.jobs ?? {})) {
      if (typeof job.if === 'string' && job.if.includes('CI_MODE')) {
        const pr = onlyCtx(job.if, ctxFor('private', 'pull_request'));
        assert.ok(pr.ok && truthy(pr.v), `${f} ${name} is skipped on a pull request in private mode`);
      }
      for (const step of job.steps ?? []) {
        assert.ok(!(typeof step.if === 'string' && step.if.includes('CI_MODE')), `${f} ${name}: a step depends on CI_MODE`);
      }
    }
    // Only the concurrency block may read CI_MODE in a gate workflow.
    const lines = src.split('\n').filter((l) => l.includes('CI_MODE') && !l.trim().startsWith('#'));
    const allowed = lines.filter((l) => /^\s*(group|cancel-in-progress):/.test(l));
    assert.equal(lines.length, allowed.length, `${f} reads CI_MODE outside its concurrency block`);
  }
});

test('CI-PRIVATE: the cancel-superseded group cancels only in private mode, only on a pull request', () => {
  let n = 0;
  for (const f of files) {
    const { doc } = load(f);
    const c = doc.concurrency;
    if (!c || typeof c.group !== 'string' || !c.group.includes('CI_MODE')) continue;
    n++;
    const run = (mode, event) => ({
      group: evaluate(c.group, ctxFor(mode, event)),
      cancel: truthy(evaluate(String(c['cancel-in-progress']), ctxFor(mode, event))),
    });
    assert.deepEqual(run('', 'pull_request'), { group: 'W-run-123', cancel: false }, `${f}: public mode shares a group`);
    assert.deepEqual(run('', 'push'), { group: 'W-run-123', cancel: false }, f);
    assert.deepEqual(run('private', 'pull_request'), { group: 'W-pr-7', cancel: true }, f);
    assert.deepEqual(run('private', 'workflow_dispatch'), { group: 'W-run-123', cancel: false }, `${f}: a manual run is cancelled`);
  }
  assert.ok(n >= 10, `only ${n} workflows cancel superseded pull request runs in private mode`);
});

test('CI-PRIVATE: no before-the-fix proof workflow is edited (any edit re-runs its old proof, which now fails)', () => {
  // A01, AP-08, F03, F04, A03 and the F18 race workflows have a job that must fail on the schema before their fix. Their own
  // file is in their paths, so changing it re-runs that proof against today's main, which has the fix: it fails (#570).
  for (const f of files) {
    const { doc, src } = load(f);
    const proof = Object.values(doc.jobs ?? {}).some((j) => /base schema|base branch|base ui|before|main's schema|\(expected\)/i.test(String(j.name ?? '')));
    if (proof) assert.ok(!src.includes('CI_MODE'), `${f} has a before-the-fix proof job, so private mode must leave it as it is`);
  }
});

test('CI-PRIVATE: e2e-local runs the 390 smoke only on a private pull request, and the full matrix everywhere else', () => {
  const { doc } = load('e2e-local.yml');
  const job = doc.jobs.e2e;
  // The run on main that private mode adds is skipped in public mode, where main never ran browser tests.
  assert.equal(typeof job.if, 'string', 'e2e-local.yml has no condition for its run on main');
  assert.equal(truthy(evaluate(job.if, ctxFor('', 'push'))), false, 'e2e-local.yml runs on main in public mode');
  assert.equal(truthy(evaluate(job.if, ctxFor('private', 'push'))), true, "e2e-local.yml doesn't run on main in private mode");
  assert.equal(truthy(evaluate(job.if, ctxFor('', 'pull_request'))), true);
  const smoke = (mode, event) => evaluate(job.env.E2E_SMOKE, ctxFor(mode, event));
  assert.equal(smoke('', 'pull_request'), '');
  assert.equal(smoke('', 'workflow_dispatch'), '');
  assert.equal(smoke('private', 'push'), '');
  assert.equal(smoke('private', 'pull_request'), '1');
  const pw = job.steps.find((s) => s.name === 'Playwright');
  assert.equal(pw.run.trim(), 'npx playwright test ${E2E_SMOKE:+--project=390}');
  const screens = job.steps.find((s) => /^Screens in Plain, Dawn and Dusk/.test(s.name ?? ''));
  assert.match(screens.if, /env\.E2E_SMOKE != '1'/);
  // Everything else in the job (sign-in, B-17, UI-MOTION, files, members) runs in both modes.
  const others = job.steps.filter((s) => s !== screens && typeof s.if === 'string' && s.if.includes('E2E_SMOKE'));
  assert.deepEqual(others.map((s) => s.name), []);
});

test('CI-PRIVATE: the evaluator reads GitHub expressions as GitHub does', () => {
  const c = ctxFor('private', 'pull_request');
  assert.equal(evaluate("${{ github.event_name == 'pull_request' && 'a' || 'b' }}", c), 'a');
  assert.equal(evaluate("vars.CI_MODE != 'private' || github.event_name == 'push'", c), false);
  assert.equal(evaluate("vars.CI_MODE == 'PRIVATE'", c), true); // GitHub compares strings case-insensitively
  assert.equal(evaluate("format('{0}-{1}', github.workflow, github.event.pull_request.number)", c), 'W-7');
  assert.throws(() => evaluate("steps.x.outputs.y == 'true'", c));
});
