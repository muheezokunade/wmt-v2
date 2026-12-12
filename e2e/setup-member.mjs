// QA-01: the staging test member for the end-to-end checks. STAGING ONLY.
//
// Makes (or finds) qa-e2e@example.test on the staging project with the service key (Auth admin
// API), then signs them in without sending any email (an admin-generated sign-in link, verified
// directly) and writes the session to e2e/.auth/session.json for Playwright. Their profile,
// membership and goal come from e2e/setup-member.sql. Safe to run again: it reuses what exists.
//
// Needs SUPABASE_URL, SUPABASE_SERVICE_KEY, SUPABASE_ANON_KEY and PROJECT_REF. Refuses production.
import { mkdirSync, writeFileSync } from 'node:fs';
import { callError, retryStep, stagingFetch } from './helpers/staging-api.mjs';

const PRODUCTION_REF = 'hnrqxljywcecfucvtyrh';
// One test member per run and attempt (E2E_EMAIL, set by deploy.yml), so two PRs' runs on staging
// never tick the same member's day at once (6 Dec: 'a tick survives a refresh' failed in a race).
const EMAIL = process.env.E2E_EMAIL || 'qa-e2e@example.test';
const sessionFile = process.env.E2E_SESSION_FILE ?? 'e2e/.auth/session.json';
if (!/^e2e\/\.auth\/(session|missed-[01])\.json$/.test(sessionFile)) throw new Error('Invalid synthetic session file');
if (!/^qa-e2e(\+pr\d+(-r\d+-a\d+(-miss[01])?)?)?@example\.test$/.test(EMAIL)) throw new Error('E2E_EMAIL must be a qa-e2e test address');
const { SUPABASE_URL: url, SUPABASE_SERVICE_KEY: service, SUPABASE_ANON_KEY: anon, PROJECT_REF: ref } = process.env;

if (!url || !service || !anon || !ref) throw new Error('SUPABASE_URL, SUPABASE_SERVICE_KEY, SUPABASE_ANON_KEY and PROJECT_REF are needed');
if (ref !== 'ymyijyrbcnudogecvacd' || url !== 'https://ymyijyrbcnudogecvacd.supabase.co' || ref === PRODUCTION_REF) throw new Error('Refusing to run against production');

// New-style secret keys go in apikey only; legacy service_role JWTs in both headers.
const auth = (key) => (key.startsWith('sb_') ? { apikey: key } : { apikey: key, Authorization: `Bearer ${key}` });

// Staging can be slow while many previews run: e2e/helpers/staging-api.mjs retries a busy answer.
async function call(path, { method = 'GET', body, key = service, prefer } = {}) {
  return stagingFetch(`${url}${path}`, {
    method,
    headers: { ...auth(key), 'Content-Type': 'application/json', ...(prefer ? { Prefer: prefer } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  }, `${method} ${path.split('?')[0]}`);
}

async function must(path, opts) {
  const r = await call(path, opts);
  if (!r.ok) throw callError(opts?.method ?? 'GET', path, r);
  return r.data;
}

// 1. The account.
let user;
const created = await call('/auth/v1/admin/users', { method: 'POST', body: { email: EMAIL, email_confirm: true } });
if (created.ok) {
  user = created.data;
} else {
  const list = await must('/auth/v1/admin/users?page=1&per_page=1000');
  user = (list.users ?? []).find((u) => u.email === EMAIL);
  if (!user) throw new Error(`Could not create or find the test member (HTTP ${created.status})`);
}

// 2. Profile, WMT membership and a goal: e2e/setup-member.sql over the staging database
// connection (the API has no table grants for the service key; automatic API access is off).

// 5. A session without email: an admin sign-in link, verified directly. The token is one-use, so a
// busy answer starts the pair again with a fresh link.
const session = await retryStep('Test member session', async () => {
  const link = await must('/auth/v1/admin/generate_link', { method: 'POST', body: { type: 'magiclink', email: EMAIL } });
  const tokenHash = link.hashed_token ?? link.properties?.hashed_token;
  if (!tokenHash) throw new Error('No sign-in token came back');
  const verified = await must('/auth/v1/verify', { method: 'POST', key: anon, body: { type: 'magiclink', token_hash: tokenHash } });
  if (!verified?.access_token) throw new Error('Verifying the sign-in token gave no session');
  return verified;
});
session.expires_at ??= Math.floor(Date.now() / 1000) + (session.expires_in ?? 3600);

mkdirSync('e2e/.auth', { recursive: true });
writeFileSync(sessionFile, JSON.stringify(session), { mode: 0o600 });
console.log(`Staging test member ${user.id ? 'ready' : 'found'} (${EMAIL}); session saved for Playwright.`);
