#!/usr/bin/env node
// F-11: sign-in stays swappable (01 Engineering Design 5.5, DEC-07).
// Fails if any app code outside src/lib/auth talks to Supabase Auth directly,
// or if any migration's policy text calls auth.uid() instead of private.current_user_id().
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const AUTH_DIR = join(root, 'src', 'lib', 'auth') + sep;

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else out.push(path);
  }
  return out;
}

const problems = [];

// 1. App code: no .auth.<call> and no auth packages outside src/lib/auth.
const APP_RULES = [
  { re: /\.auth\.[a-zA-Z]/, why: 'calls Supabase Auth directly' },
  { re: /from\s+['"]@supabase\/(auth-js|auth-ui-react|ssr)['"]/, why: 'imports an auth package' },
];
for (const file of walk(join(root, 'src')).filter((f) => /\.(ts|tsx)$/.test(f))) {
  if (file.startsWith(AUTH_DIR)) continue;
  readFileSync(file, 'utf8')
    .split('\n')
    .forEach((line, i) => {
      for (const rule of APP_RULES) {
        if (rule.re.test(line)) problems.push(`${relative(root, file)}:${i + 1} ${rule.why}: ${line.trim()}`);
      }
    });
}

// 2. Migrations: auth.uid() may appear only inside private.current_user_id().
for (const file of walk(join(root, 'supabase', 'migrations')).filter((f) => f.endsWith('.sql'))) {
  const sql = readFileSync(file, 'utf8');
  const withoutHelper = sql.replace(/create function private\.current_user_id\(\)[\s\S]*?\$\$[\s\S]*?\$\$;/g, '');
  withoutHelper.split('\n').forEach((line, i) => {
    const code = line.replace(/--.*$/, '');
    if (/auth\.uid\s*\(/.test(code)) problems.push(`${relative(root, file)}:${i + 1} calls auth.uid() directly: ${line.trim()}`);
  });
}

if (problems.length) {
  console.error('Sign-in must stay in src/lib/auth and policies must use private.current_user_id() (F-11):');
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
console.log('Auth boundary OK: no auth calls outside src/lib/auth; no auth.uid() outside private.current_user_id().');
