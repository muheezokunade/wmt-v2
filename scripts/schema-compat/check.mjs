#!/usr/bin/env node
// F-13 (#266): does this database still serve that app? Usage:
//   node scripts/schema-compat/check.mjs --src <old app's src dir> --db <postgres url> [--allow <json>]
// Reads the app's contract (app-contract.mjs), reads the database's public catalog with psql, and
// fails (exit 1) for anything the app uses that is gone or no longer accepts what the app sends:
//   - an RPC that no longer exists, has lost an argument the app passes, needs an argument the app
//     doesn't pass, or can't be executed by anon or authenticated any more
//   - a table or view that no longer exists, or a column that is gone or no longer readable,
//     insertable or updatable by anon or authenticated as the app uses it
// A deliberate contract step (docs/engineering/rules.md, "expand before deployment, contract
// later") is listed in the --allow file with its reason, and reported instead of failing.
// Read-only: one SELECT on the catalog. Point it at a local or disposable database only.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { readContract } from './app-contract.mjs';

const CATALOG_SQL = `
select json_build_object(
  'functions', coalesce((
    select json_agg(json_build_object(
      'name', p.proname,
      'args', coalesce((select json_agg(a.name order by a.n) from unnest(p.proargnames, coalesce(p.proargmodes, array_fill('i'::"char", array[coalesce(cardinality(p.proargnames), 0)]))) with ordinality a(name, mode, n) where a.mode in ('i', 'b', 'v')), '[]'),
      'nargs', p.pronargs,
      'defaults', p.pronargdefaults,
      'callable', has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')))
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind in ('f', 'p')), '[]'),
  'relations', coalesce((
    select json_agg(json_build_object(
      'name', c.relname,
      'columns', coalesce((select json_object_agg(a.attname, json_build_object(
          'select', has_column_privilege('anon', c.oid, a.attnum, 'select') or has_column_privilege('authenticated', c.oid, a.attnum, 'select'),
          'insert', has_column_privilege('anon', c.oid, a.attnum, 'insert') or has_column_privilege('authenticated', c.oid, a.attnum, 'insert'),
          'update', has_column_privilege('anon', c.oid, a.attnum, 'update') or has_column_privilege('authenticated', c.oid, a.attnum, 'update')))
        from pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped), '{}')))
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'v', 'm', 'p', 'f')), '[]'))`;

export function readCatalog(db) {
  const out = execFileSync('psql', [db, '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-c', CATALOG_SQL], { encoding: 'utf8', maxBuffer: 64 << 20 });
  return JSON.parse(out);
}

/** Every way the database fails the app's contract, as { kind, name, problem, where }. */
export function compare(contract, catalog) {
  const problems = [];
  const fns = new Map();
  for (const f of catalog.functions) fns.set(f.name, [...(fns.get(f.name) ?? []), f]);
  const rels = new Map(catalog.relations.map((r) => [r.name, r]));

  for (const call of contract.rpcs) {
    const overloads = fns.get(call.name) ?? [];
    const add = (problem) => problems.push({ kind: 'rpc', name: call.name, problem, where: call.where });
    if (!overloads.length) { add('function is gone'); continue; }
    // PostgREST picks the overload whose argument names match the call.
    const fits = overloads.filter((f) => {
      const required = f.args.slice(0, f.nargs - f.defaults);
      return call.args.every((a) => f.args.includes(a)) && (call.open || required.every((a) => call.args.includes(a)));
    });
    if (!fits.length) {
      const f = overloads[0];
      const missing = call.args.filter((a) => !f.args.includes(a));
      const needed = f.args.slice(0, f.nargs - f.defaults).filter((a) => !call.args.includes(a));
      add(missing.length ? `no longer takes ${missing.join(', ')}` : `now needs ${needed.join(', ')}, which the app doesn't send`);
    } else if (!fits.some((f) => f.callable)) add('anon and authenticated can no longer execute it');
  }

  for (const use of contract.tables) {
    const rel = rels.get(use.name);
    const add = (problem) => problems.push({ kind: 'table', name: use.name, problem, where: use.where });
    if (!rel) { add('table or view is gone'); continue; }
    for (const [action, cols] of Object.entries(use.columns)) {
      for (const col of cols) {
        const c = rel.columns[col];
        if (!c) add(`column ${col} is gone`);
        else if (!c[action]) add(`column ${col} can no longer be ${action === 'select' ? 'read' : action === 'insert' ? 'inserted' : 'updated'} by anon or authenticated`);
      }
    }
  }
  // One line per distinct problem; the first place the app uses it is enough to find it.
  const seen = new Set();
  return problems.filter((p) => {
    const key = `${p.kind}|${p.name}|${p.problem}`;
    return seen.has(key) ? false : (seen.add(key), true);
  });
}

/** Splits problems into failures and listed contract steps. */
export function applyAllowList(problems, allow) {
  const listed = (p) => allow.find((a) => a.kind === p.kind && a.name === p.name && (!a.problem || p.problem.includes(a.problem)));
  return { failures: problems.filter((p) => !listed(p)), allowed: problems.filter(listed).map((p) => ({ ...p, reason: listed(p).reason })) };
}

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const src = arg('src');
  const db = arg('db') ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
  const allowFile = arg('allow');
  if (!src || !existsSync(src)) { console.error('usage: check.mjs --src <app src dir> [--db <url>] [--allow <json>]'); process.exit(2); }
  if (/supabase\.co|pooler\.supabase|hnrqxljywcecfucvtyrh/.test(db)) { console.error('Refusing a hosted database: point this at a local or disposable one.'); process.exit(2); }
  const contract = readContract(src);
  const { failures, allowed } = applyAllowList(compare(contract, readCatalog(db)), allowFile ? JSON.parse(readFileSync(allowFile, 'utf8')) : []);
  console.log(`# the app at ${src} calls ${new Set(contract.rpcs.map((r) => r.name)).size} RPCs and uses ${new Set(contract.tables.map((t) => t.name)).size} tables`);
  for (const a of allowed) console.log(`# listed contract step: ${a.kind} ${a.name}: ${a.problem} (${a.reason})`);
  for (const f of failures) console.log(`not ok - ${f.kind} ${f.name}: ${f.problem} (used at ${f.where})`);
  if (failures.length) {
    console.log(`# ${failures.length} break(s): the app at ${src} would fail against this schema. Expand first, or list a deliberate contract step in ${allowFile ?? 'the allow file'}.`);
    process.exit(1);
  }
  console.log('ok - this schema still serves that app');
}
