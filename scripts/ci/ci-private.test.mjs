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
import { readFileSync, readdirSync, existsSync, mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import yaml from 'js-yaml';
import { spawnSync } from 'node:child_process';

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
const PROOF = /base schema|base branch|base ui|before|main's schema|\(expected\)|matrix\.schema/i;
const isProof = (doc) => Object.entries(doc.jobs ?? {}).some(([key, j]) => PROOF.test(String(j.name ?? '')) || PROOF.test(key));
// Workflows CI-PRIVATE adds, which exist only for private mode.
const OWN = ['main-audit.yml', 'gates-on-main.yml'];
// Gates that, in private mode, skip pull requests and run once on the merge to main (gates-on-main.yml starts them).
const MARK = '# CI-PRIVATE: gate on main';
// Scheduled jobs that run on a slower schedule in private mode: [workflow, public cron, private cron].
const CADENCE = [
  ['uptime.yml', '3,13,23,33,43,53 * * * *', '3 */6 * * *'],
  ['job-health.yml', '*/10 * * * *', '7 */6 * * *'],
  ['staging-cleanup.yml', '30 3 * * *', '30 3 * * 0'],
];
const gateOnMain = (f) => readFileSync(join(wfDir, f), 'utf8').includes('\n' + MARK);

// A small evaluator for the part of GitHub's expression language these conditions use: string literals, the
// contexts below, ==, !=, !, &&, || (returning operands, as GitHub does), parentheses and format().
export function evaluate(expr, ctx) {
  const src = expr.replace(/^\$\{\{\s*|\s*\}\}$/g, '');
  const toks = [];
  const re = /\s*(?:('(?:[^']|'')*')|(==|!=|&&|\|\||[()!,\[\]])|([A-Za-z_][A-Za-z0-9_.-]*))/y;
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
    if ((t.id === 'secrets' || t.id === 'vars') && eat('[')) {
      const key = String(or()).toUpperCase();
      if (!eat(']')) throw new Error(`missing ]: ${expr}`);
      return t.id === 'vars' && key === 'CI_MODE' ? ctx['vars.CI_MODE'] : `${t.id === 'secrets' ? 'secret' : 'var'}:${key}`;
    }
    if (t.id) {
      if (t.id in ctx) return ctx[t.id];
      const named = /^(secrets|vars)\.([A-Za-z0-9_]+)$/.exec(t.id);
      if (named && ctx.$named) return `${named[1] === 'secrets' ? 'secret' : 'var'}:${named[2].toUpperCase()}`;
      throw new Error(`unknown context ${t.id} in: ${expr}`);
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
  'github.event.schedule': '',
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
      const original = MOVED.includes(f);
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
          assert.ok(MOVED.includes(f) || gateOnMain(f), `${f} ${name} is skipped on pull requests in private mode, but it isn't a moved workflow`);
        }
      }
      if (MOVED.includes(f)) {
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
  assert.deepEqual([...skipped].sort(), [...MOVED, ...files.filter(gateOnMain)].sort());
});

const GUARD = 'Private mode: production only from main, started by muheezokunade';

test('CI-PRIVATE: no money, database or security gate is skipped or cut down on a pull request', () => {
  for (const f of files) {
    if (MOVED.includes(f) || OWN.includes(f) || gateOnMain(f) || CADENCE.some(([w]) => w === f) || f === 'e2e-local.yml') continue;
    const { doc, src } = load(f);
    for (const [name, job] of Object.entries(doc.jobs ?? {})) {
      if (typeof job.if === 'string' && job.if.includes('CI_MODE')) {
        const pr = onlyCtx(job.if, ctxFor('private', 'pull_request'));
        assert.ok(pr.ok && truthy(pr.v), `${f} ${name} is skipped on a pull request in private mode`);
      }
      for (const step of job.steps ?? []) {
        if (typeof step.if === 'string' && step.if.includes('CI_MODE')) {
          assert.equal(step.name, GUARD, `${f} ${name}: a step other than the production guard depends on CI_MODE`);
          assert.equal(step.if.trim(), "vars.CI_MODE == 'private'");
        }
      }
    }
    // A gate workflow reads CI_MODE only to cancel superseded runs, to drop the environment, to pick the target's
    // repository secret or variable, or to run the production guard.
    const other = src.split('\n').filter((l) => l.includes('CI_MODE') && !l.trim().startsWith('#'))
      .filter((l) => !/^\s*(group|cancel-in-progress|environment):/.test(l) && !/(secrets|vars)\[format\('\{0\}[A-Z0-9_]+', vars\.CI_MODE == 'private' && format\('\{0\}_', /.test(l) && !/^\s*if: vars\.CI_MODE == 'private'$/.test(l));
    assert.deepEqual(other, [], `${f} reads CI_MODE in an unexpected place`);
  }
});

// Every context a job with an environment can see: the events, and each target a matrix or an input can name.
const envCtxs = () => {
  const out = [];
  for (const event of ['pull_request', 'push', 'workflow_dispatch', 'schedule'])
    for (const t of ['staging', 'production']) out.push({ event, t });
  return out;
};
const jobCtx = (mode, { event, t }) => ({ ...ctxFor(mode, event), 'matrix.target': t, 'inputs.target': t, $named: true });
const exprs = (v) => (typeof v === 'string' ? [...v.matchAll(/\$\{\{([\s\S]*?)\}\}/g)].map((m) => m[1]) : []);

test('CI-PRIVATE: jobs with an environment keep it in public mode and drop it in private mode', () => {
  let n = 0;
  for (const f of files) {
    const { doc } = load(f);
    if (isProof(doc)) continue;
    for (const [name, job] of Object.entries(doc.jobs ?? {})) {
      if (!('environment' in job)) continue;
      n++;
      const env = String(job.environment);
      assert.match(env, /^\$\{\{ vars\.CI_MODE != 'private' && /, `${f} ${name}: the environment doesn't depend on CI_MODE`);
      for (const c of envCtxs()) {
        assert.equal(evaluate(env, jobCtx('private', c)), '', `${f} ${name}: an environment in private mode`);
        assert.ok(['staging', 'production'].includes(evaluate(env, jobCtx('', c))), `${f} ${name}: public mode lost its environment`);
      }
    }
  }
  assert.ok(n >= 40, `only ${n} jobs with an environment`);
});

test("CI-PRIVATE: in private mode a job reads its target's STAGING_ or PRODUCTION_ secret and variable; public mode reads the same names as before", () => {
  const needed = new Set();
  for (const f of files) {
    const { doc } = load(f);
    if (isProof(doc)) continue;
    for (const [name, job] of Object.entries(doc.jobs ?? {})) {
      if (!('environment' in job)) continue;
      const text = yaml.dump(job, { lineWidth: -1 });
      // No secret is read by its bare name, except the token GitHub makes and names that already say their target.
      const bare = [...text.matchAll(/secrets\.([A-Z0-9_]+)/g)].map((m) => m[1]).filter((k) => k !== 'GITHUB_TOKEN' && !/(^|_)(STAGING|PRODUCTION)_/.test(k));
      assert.deepEqual(bare, [], `${f} ${name}: a secret read by its bare name`);
      const lookups = exprs(text).filter((e) => /(secrets|vars)\[format/.test(e));
      for (const c of envCtxs()) {
        const target = evaluate(String(job.environment), jobCtx('', c)).toUpperCase();
        for (const e of lookups) {
          for (const m of e.matchAll(/(secrets|vars)\[format\('\{0\}([A-Z0-9_]+)'/g)) {
            const kind = m[1] === 'secrets' ? 'secret' : 'var';
            const one = `${m[1]}[format('{0}${m[2]}'` + e.slice(m.index + m[0].length).split(')]')[0] + ')]';
            assert.equal(evaluate(one, jobCtx('', c)), `${kind}:${m[2]}`, `${f} ${name}: public mode changed ${m[2]}`);
            assert.equal(evaluate(one, jobCtx('private', c)), `${kind}:${target}_${m[2]}`, `${f} ${name}: private mode reads the wrong ${m[2]}`);
            needed.add(`${kind}:${target}_${m[2]}`);
          }
        }
      }
    }
  }
  assert.ok(needed.size > 20, `only ${needed.size} target names`);
  const doc = readFileSync(docPath, 'utf8');
  const missing = [...needed].map((k) => k.split(':')[1]).filter((k) => !doc.includes('`' + k + '`'));
  assert.deepEqual([...new Set(missing)].sort(), [], "ci-private.md's checklist doesn't name every repository secret and variable to create");
});

test('CI-PRIVATE: every job that can reach production starts with the private-mode guard', () => {
  let n = 0;
  for (const f of files) {
    const { doc } = load(f);
    if (isProof(doc)) continue;
    for (const [name, job] of Object.entries(doc.jobs ?? {})) {
      if (!('environment' in job)) continue;
      const prod = envCtxs().some((c) => evaluate(String(job.environment), jobCtx('', c)) === 'production');
      const first = (job.steps ?? [])[0] ?? {};
      if (!prod) { assert.notEqual(first.name, GUARD, `${f} ${name}: staging only, no guard needed`); continue; }
      n++;
      assert.equal(first.name, GUARD, `${f} ${name} can reach production without the guard as its first step`);
      assert.equal(first.env.CI_REF, '${{ github.ref }}');
      assert.equal(first.env.CI_ACTOR, '${{ github.triggering_actor }}');
      for (const c of envCtxs()) {
        const env = String(job.environment);
        const t = evaluate(first.env.CI_TARGET, jobCtx('', c));
        assert.equal(t, evaluate(env, jobCtx('', c)), `${f} ${name}: the guard checks a different target from the job's`);
      }
    }
  }
  assert.ok(n >= 10, `only ${n} production jobs guarded`);
});

test('CI-PRIVATE: the guard lets production through only from main, started by muheezokunade', () => {
  const { doc } = load('deploy.yml');
  const step = Object.values(doc.jobs).flatMap((j) => j.steps ?? []).find((s) => s.name === GUARD);
  const run = (CI_TARGET, CI_REF, CI_ACTOR) =>
    spawnSync('bash', ['-c', step.run], { env: { PATH: process.env.PATH, CI_TARGET, CI_REF, CI_ACTOR }, encoding: 'utf8' }).status;
  assert.equal(run('production', 'refs/heads/main', 'muheezokunade'), 0);
  assert.equal(run('PRODUCTION', 'refs/heads/main', 'muheezokunade'), 0);
  assert.equal(run('staging', 'refs/pull/7/merge', 'someone-else'), 0);
  assert.notEqual(run('production', 'refs/heads/feature', 'muheezokunade'), 0);
  assert.notEqual(run('production', 'refs/heads/main', 'someone-else'), 0);
  assert.notEqual(run('production', 'refs/heads/main', ''), 0);
  assert.notEqual(run('', 'refs/heads/main', 'muheezokunade'), 0);
  // Every copy of the guard is the same script.
  for (const f of files) {
    for (const j of Object.values(load(f).doc.jobs ?? {})) for (const s of j.steps ?? []) if (s.name === GUARD) assert.equal(s.run, step.run, f);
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
    if (isProof(doc)) assert.ok(!src.includes('CI_MODE'), `${f} has a before-the-fix proof job, so private mode must leave it as it is`);
  }
});

test('CI-PRIVATE: e2e-local runs the 390 smoke only on a private pull request, and the full matrix everywhere else', () => {
  const { doc } = load('e2e-local.yml');
  const job = doc.jobs.e2e;
  // The nightly full run that private mode adds is skipped in public mode, where every PR runs the full matrix.
  assert.ok('schedule' in triggers(doc) && !('push' in triggers(doc)), 'e2e-local.yml: a nightly run, and no run on each merge');
  assert.equal(typeof job.if, 'string', 'e2e-local.yml has no condition for its nightly run');
  assert.equal(truthy(evaluate(job.if, ctxFor('', 'schedule'))), false, 'e2e-local.yml runs nightly in public mode');
  assert.equal(truthy(evaluate(job.if, ctxFor('private', 'schedule'))), true, "e2e-local.yml doesn't run nightly in private mode");
  assert.equal(truthy(evaluate(job.if, ctxFor('', 'pull_request'))), true);
  const scope = job.steps.find((st) => st.id === 'scope');
  assert.match(scope.run, /GITHUB_EVENT_NAME" = schedule[\s\S]*86400[\s\S]*prose=true/, 'the nightly run must skip when main is unchanged');
  const smoke = (mode, event) => evaluate(job.env.E2E_SMOKE, ctxFor(mode, event));
  assert.equal(smoke('', 'pull_request'), '');
  assert.equal(smoke('', 'workflow_dispatch'), '');
  assert.equal(smoke('private', 'schedule'), '');
  assert.equal(smoke('private', 'pull_request'), '1');
  const pw = job.steps.find((s) => s.name === 'Playwright');
  assert.equal(pw.run.trim(), 'npx playwright test ${E2E_SMOKE:+--project=390}');
  const screens = job.steps.find((s) => /^Screens in Plain, Dawn and Dusk/.test(s.name ?? ''));
  assert.match(screens.run, /^\s*# CI-PRIVATE[^\n]*\n\s*if \[ "\$E2E_SMOKE" = 1 \]; then [^\n]*exit 0; fi\n/);
  // Everything else in the job (sign-in, B-17, UI-MOTION, files, members) runs in both modes.
  const others = job.steps.filter((s) => s !== screens && typeof s.if === 'string' && s.if.includes('E2E_SMOKE'));
  assert.deepEqual(others.map((s) => s.name), []);
});

test('CI-PRIVATE: the gates moved to main skip only pull requests in private mode, and can be started on main', () => {
  const moved = files.filter(gateOnMain);
  assert.ok(moved.length >= 25, `only ${moved.length} gates run on main in private mode`);
  for (const f of moved) {
    const { doc, src } = load(f);
    assert.ok(!isProof(doc), `${f} is a before-the-fix proof workflow`);
    assert.ok(!/^\s*environment:/m.test(src), `${f} uses an environment`);
    assert.ok('workflow_dispatch' in triggers(doc), `${f} can't be started on main`);
    assert.ok(Array.isArray(triggers(doc).pull_request?.paths), `${f} has no pull_request paths`);
    for (const [name, job] of Object.entries(doc.jobs)) {
      for (const mode of ['', 'private'])
        for (const event of ['push', 'workflow_dispatch']) {
          const before = job.if === "github.event_name != 'pull_request' || vars.CI_MODE != 'private'" ? true : truthy(evaluate(String(job.if ?? 'true'), ctxFor(mode, event)));
          assert.equal(truthy(evaluate(String(job.if ?? 'true'), ctxFor(mode, event))), before, `${f} ${name}`);
        }
      const pub = truthy(evaluate(String(job.if ?? 'true'), ctxFor('', 'pull_request')));
      const priv = truthy(evaluate(String(job.if ?? 'true'), ctxFor('private', 'pull_request')));
      assert.equal(priv, false, `${f} ${name} still runs on a private pull request`);
      if (job.if === "github.event_name != 'pull_request' || vars.CI_MODE != 'private'") assert.equal(pub, true, `${f} ${name}`);
      assert.equal(truthy(evaluate(String(job.if ?? 'true'), ctxFor('private', 'workflow_dispatch'))) || /event_name == 'push'/.test(String(job.if)), true, `${f} ${name} doesn't run when started on main`);
    }
  }
});

test("CI-PRIVATE: gates-on-main reads each gate's pull_request paths and starts exactly the gates a merge touched", () => {
  const { doc } = load('gates-on-main.yml');
  assert.deepEqual(triggers(doc), { push: { branches: ['main'] } });
  assert.equal(truthy(evaluate(doc.jobs.dispatch.if, ctxFor('', 'push'))), false);
  assert.equal(truthy(evaluate(doc.jobs.dispatch.if, ctxFor('private', 'push'))), true);
  assert.deepEqual(doc.permissions, { contents: 'read', actions: 'write' });
  // The script's path reader agrees with a YAML parser for every gate it starts.
  const script = join(root, 'scripts/ci/gates-on-main.sh');
  const awk = readFileSync(script, 'utf8').match(/pr_paths\(\) \{\n  awk '([\s\S]*?)' "\$1"\n\}/)[1].replace(/'"'"'/g, "'");
  for (const f of files.filter(gateOnMain)) {
    const got = spawnSync('awk', [awk, join(wfDir, f)], { encoding: 'utf8' }).stdout.trim().split('\n');
    assert.deepEqual(got, triggers(load(f).doc).pull_request.paths, f);
  }
  // A throwaway repository: two gates, a merge that touches one gate's files only.
  const dir = mkdtempSync(join(tmpdir(), 'gates-'));
  const git = (...a) => spawnSync('git', ['-C', dir, ...a], { encoding: 'utf8' });
  mkdirSync(join(dir, '.github/workflows'), { recursive: true });
  mkdirSync(join(dir, 'scripts/ci'), { recursive: true });
  mkdirSync(join(dir, 'supabase/migrations'), { recursive: true });
  mkdirSync(join(dir, 'docs'), { recursive: true });
  writeFileSync(join(dir, 'scripts/ci/gates-on-main.sh'), readFileSync(script));
  const gate = (paths) => `name: G\non:\n  pull_request:\n    paths:\n${paths.map((p) => `      - '${p}'`).join('\n')}\n  workflow_dispatch:\n${MARK}\njobs:\n  t:\n    runs-on: ubuntu-latest\n    steps: [{run: 'true'}]\n`;
  writeFileSync(join(dir, '.github/workflows/db-gate.yml'), gate(['supabase/migrations/**']));
  writeFileSync(join(dir, '.github/workflows/docs-gate.yml'), gate(['docs/*.md']));
  writeFileSync(join(dir, '.github/workflows/other.yml'), 'name: O\non: push\njobs: {}\n');
  writeFileSync(join(dir, 'README.md'), 'x');
  git('init', '-q'); git('-c', 'user.email=t@example.test', '-c', 'user.name=t', 'add', '-A'); git('-c', 'user.email=t@example.test', '-c', 'user.name=t', 'commit', '-qm', 'a');
  const before = git('rev-parse', 'HEAD').stdout.trim();
  writeFileSync(join(dir, 'supabase/migrations/1_x.sql'), 'select 1;');
  writeFileSync(join(dir, 'docs/deep'), '');
  mkdirSync(join(dir, 'docs/sub'), { recursive: true });
  writeFileSync(join(dir, 'docs/sub/n.md'), 'not docs/*.md');
  git('-c', 'user.email=t@example.test', '-c', 'user.name=t', 'add', '-A'); git('-c', 'user.email=t@example.test', '-c', 'user.name=t', 'commit', '-qm', 'b');
  const after = git('rev-parse', 'HEAD').stdout.trim();
  const out = spawnSync('bash', [join(dir, 'scripts/ci/gates-on-main.sh'), before, after], { cwd: dir, env: { ...process.env, DRY_RUN: '1' }, encoding: 'utf8' });
  assert.equal(out.status, 0, out.stderr);
  assert.match(out.stdout, /^db-gate\.yml \(changed: supabase\/migrations\/1_x\.sql\)$/m);
  assert.doesNotMatch(out.stdout, /docs-gate|other/);
  assert.match(out.stdout, /1 gate\(s\) for this merge\./);
});

test('CI-PRIVATE: three scheduled jobs run on a slower schedule in private mode, and as before in public mode', () => {
  for (const [f, fast, slow] of CADENCE) {
    const { doc } = load(f);
    const crons = triggers(doc).schedule.map((c) => c.cron);
    assert.deepEqual(crons, [fast, slow], f);
    for (const [name, job] of Object.entries(doc.jobs)) {
      const at = (mode, event, cron) => truthy(evaluate(job.if, { ...ctxFor(mode, event), 'github.event.schedule': cron ?? '' }));
      assert.equal(at('', 'schedule', fast), true, `${f} ${name}: public mode lost its schedule`);
      assert.equal(at('', 'schedule', slow), false, `${f} ${name}: public mode runs the slow schedule too`);
      assert.equal(at('private', 'schedule', fast), false, `${f} ${name}: private mode runs the fast schedule`);
      assert.equal(at('private', 'schedule', slow), true, `${f} ${name}: private mode never runs`);
      assert.equal(at('', 'workflow_dispatch'), true);
      assert.equal(at('private', 'workflow_dispatch'), true);
    }
  }
});

test('CI-PRIVATE: the main audit runs daily in private mode only, and by hand in either mode', () => {
  const { doc } = load('main-audit.yml');
  const job = doc.jobs.audit;
  const on = triggers(doc);
  assert.deepEqual(Object.keys(on).sort(), ['schedule', 'workflow_dispatch']);
  assert.equal(truthy(evaluate(job.if, ctxFor('', 'schedule'))), false);
  assert.equal(truthy(evaluate(job.if, ctxFor('private', 'schedule'))), true);
  assert.equal(truthy(evaluate(job.if, ctxFor('', 'workflow_dispatch'))), true);
  assert.deepEqual(doc.permissions, { contents: 'read', issues: 'write', 'pull-requests': 'read', checks: 'read', actions: 'read' });
});

test('CI-PRIVATE: the evaluator reads GitHub expressions as GitHub does', () => {
  const c = ctxFor('private', 'pull_request');
  assert.equal(evaluate("${{ github.event_name == 'pull_request' && 'a' || 'b' }}", c), 'a');
  assert.equal(evaluate("vars.CI_MODE != 'private' || github.event_name == 'push'", c), false);
  assert.equal(evaluate("vars.CI_MODE == 'PRIVATE'", c), true); // GitHub compares strings case-insensitively
  assert.equal(evaluate("format('{0}-{1}', github.workflow, github.event.pull_request.number)", c), 'W-7');
  assert.throws(() => evaluate("steps.x.outputs.y == 'true'", c));
});
