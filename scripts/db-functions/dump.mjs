// The current body of every database function, one file each. Many migrations patch a function in place
// (pg_get_functiondef + replace), so no file in supabase/migrations holds what my_day, say, does today.
//   DB_URL=postgresql://… node scripts/db-functions/dump.mjs <folder>      (a local database only)
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const SQL = `
select coalesce(json_agg(f order by f.schema, f.name, f.args), '[]') from (
  select n.nspname as schema, p.proname as name, pg_get_function_identity_arguments(p.oid) as args,
         pg_get_functiondef(p.oid) as body,
         (select coalesce(json_agg(r order by r), '[]') from unnest(array['anon', 'authenticated', 'service_role']) r
           where has_function_privilege(r, p.oid, 'execute')) as roles,
         (select coalesce(json_agg(t.tgname || ' on ' || t.tgrelid::regclass order by t.tgrelid::regclass::text, t.tgname), '[]')
            from pg_trigger t where t.tgfoid = p.oid and not t.tgisinternal) as triggers
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'private') and p.prokind in ('f', 'p')
     and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')) f`;

/** Only this machine: the reference is public, and it describes the migrations, not a live database. */
export function assertLocal(url) {
  let host = '';
  try { host = new URL(url).hostname; } catch { /* refused below */ }
  if (!['127.0.0.1', 'localhost'].includes(host)) throw new Error('DB_URL must be a database on this machine');
}

/** { 'public/my_day.sql': text }. Two functions of one name (overloads) share a file. */
export function render(functions, migrations = []) {
  const files = {};
  for (const f of functions) {
    const path = `${f.schema}/${f.name}.sql`;
    // Created, or patched by its quoted name ('public.my_day(uuid)'::regprocedure). Not every call to it.
    const mention = new RegExp(`(?:function\\s+|')${f.schema}\\.${f.name}\\s*\\(`, 'i');
    const ignore = /^\s*(?:revoke|grant|comment)\b.*$/gim;
    const text = [
      `-- ${f.schema}.${f.name}(${f.args})`,
      `-- Can run it: ${f.roles.length ? f.roles.join(', ') : 'only other database functions'}`,
      ...(f.triggers.length ? [`-- Trigger: ${f.triggers.join(', ')}`] : []),
      '-- Migrations that create or patch it:',
      ...migrations.filter((m) => mention.test(m.text.replace(ignore, ''))).map((m) => `--   ${m.name}`),
      '',
      `${f.body.trimEnd()};`,
      '',
    ].join('\n');
    files[path] = files[path] ? `${files[path]}\n${text}` : text;
  }
  return files;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const out = process.argv[2];
  const url = process.env.DB_URL ?? '';
  if (!out) throw new Error('usage: dump.mjs <folder>');
  assertLocal(url);
  const found = JSON.parse(execFileSync('psql', [url, '-XqAt', '-v', 'ON_ERROR_STOP=1', '-c', SQL], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }));
  if (!found.length) throw new Error('No functions found: were the migrations applied?');
  const dir = 'supabase/migrations';
  const migrations = readdirSync(dir).filter((n) => n.endsWith('.sql')).sort().map((name) => ({ name, text: readFileSync(join(dir, name), 'utf8') }));
  for (const schema of ['public', 'private']) {
    rmSync(join(out, schema), { recursive: true, force: true });
    mkdirSync(join(out, schema), { recursive: true });
  }
  const files = render(found, migrations);
  for (const [path, text] of Object.entries(files)) writeFileSync(join(out, path), text);
  console.log(`${found.length} functions in ${Object.keys(files).length} files`);
}
