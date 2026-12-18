// UI check on staging (#27, 18 Dec): a synthetic admin for this run. STAGING ONLY.
//
// Makes qa-uicheck+<RUN_ID>@example.test with the Auth admin API, gives it the admin role in staging's WMT Space
// (scripts/looks/staging-ui-admin.sql), signs it in without an email (an admin sign-in link, verified directly), then
// takes the two-step sign-in with an authenticator key made for this run and kept only in this process. The session
// goes to ADMIN_SESSION_FILE (outside the checkout); nothing secret is printed. A new address each run, because an
// account that already has a key can't add another without it. The workflow sets the role back to member at the end.
//
// Needs SUPABASE_URL, SUPABASE_SERVICE_KEY, SUPABASE_ANON_KEY, PROJECT_REF, DB_URL, RUN_ID and ADMIN_SESSION_FILE.
import { createHmac } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { callError, retryStep, stagingFetch } from '../../e2e/helpers/staging-api.mjs';

const PRODUCTION_REF = 'hnrqxljywcecfucvtyrh';
const { SUPABASE_URL: url, SUPABASE_SERVICE_KEY: service, SUPABASE_ANON_KEY: anon, PROJECT_REF: ref, DB_URL: db, RUN_ID: run,
  ADMIN_SESSION_FILE: file } = process.env;
if (!url || !service || !anon || !ref || !db || !run || !file) throw new Error('SUPABASE_URL, SUPABASE_SERVICE_KEY, SUPABASE_ANON_KEY, PROJECT_REF, DB_URL, RUN_ID and ADMIN_SESSION_FILE are needed');
if (ref === PRODUCTION_REF || url.includes(PRODUCTION_REF) || db.includes(PRODUCTION_REF)) throw new Error('Refusing to run against production');
if (!/^\d{1,20}$/.test(run)) throw new Error('RUN_ID must be a number');
const EMAIL = `qa-uicheck+${run}@example.test`;

const keyed = (key) => (key.startsWith('sb_') ? { apikey: key } : { apikey: key, Authorization: `Bearer ${key}` });
async function must(path, { method = 'POST', key = anon, token, body } = {}) {
  const r = await stagingFetch(`${url}${path}`, {
    method,
    headers: { ...keyed(key), ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }, `${method} ${path.split('?')[0]}`);
  if (!r.ok) throw callError(method, path, r);
  return r.data;
}
// RFC 6238, 30 s steps, 6 digits: the authenticator app's code for the key made below.
function totp(secret, at = Date.now()) {
  const bits = [...secret.replace(/=+$/, '').toUpperCase()].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const hash = createHmac('sha1', Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)))).update(counter).digest();
  return String((hash.readUInt32BE(hash[hash.length - 1] & 0xf) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

// 1. The account, then its admin role (psql: the service key has no table grants).
const made = await stagingFetch(`${url}/auth/v1/admin/users`, {
  method: 'POST', headers: { ...keyed(service), 'Content-Type': 'application/json' }, body: JSON.stringify({ email: EMAIL, email_confirm: true }),
}, 'POST /auth/v1/admin/users');
if (!made.ok && made.status !== 422) throw callError('POST', '/auth/v1/admin/users', made);
execFileSync('psql', [db, '-X', '-q', '-v', `email=${EMAIL}`, '-v', 'mode=grant', '-f', 'scripts/looks/staging-ui-admin.sql'], { stdio: ['ignore', 'ignore', 'inherit'] });

// 2. Signed in, then the second step.
const session = await retryStep('Admin session', async () => {
  const link = await must('/auth/v1/admin/generate_link', { key: service, body: { type: 'magiclink', email: EMAIL } });
  const first = await must('/auth/v1/verify', { body: { type: 'magiclink', token_hash: link.hashed_token ?? link.properties?.hashed_token } });
  const factor = await must('/auth/v1/factors', { token: first.access_token, body: { factor_type: 'totp', friendly_name: `ui-check ${run}` } });
  const challenge = await must(`/auth/v1/factors/${factor.id}/challenge`, { token: first.access_token, body: {} });
  return must(`/auth/v1/factors/${factor.id}/verify`, { token: first.access_token, body: { challenge_id: challenge.id, code: totp(factor.totp.secret) } });
});
session.expires_at ??= Math.floor(Date.now() / 1000) + (session.expires_in ?? 3600);
writeFileSync(file, JSON.stringify(session), { mode: 0o600 });
console.log(`Staging UI check admin ready (${EMAIL}), two-step sign-in done.`);
