// G-04 (Reviewer, #27, 13 Dec 16:10): "a member crossing 4,000 XP is promoted to Green at once, with the
// celebration and certificate", as an e2e on staging with a fixture member. STAGING ONLY.
// Belts are never taken away, so each run needs a member who has never been Green: this makes a fresh
// one (qa-belt+pr<N>-<time>@example.test, email confirmed, nothing sent) and signs them in without email,
// like e2e/setup-member.mjs. e2e/setup-belt.sql gives them a membership and 3,995 XP; e2e/belt.spec.ts
// closes their day in the app (+5 XP) and expects the Green belt at once. e2e/cleanup-belt.mjs deletes
// exactly this account after the run.
//   Writes e2e/.auth/belt.json { email, userId } and the session e2e/.auth/fixture-belt.json.
// Needs SUPABASE_URL, SUPABASE_SERVICE_KEY, SUPABASE_ANON_KEY and PROJECT_REF. Refuses production.
import { mkdirSync, writeFileSync } from 'node:fs';
import { callError, retryStep, stagingFetch } from './helpers/staging-api.mjs';

const PRODUCTION_REF = 'hnrqxljywcecfucvtyrh';
const { SUPABASE_URL: url, SUPABASE_SERVICE_KEY: service, SUPABASE_ANON_KEY: anon, PROJECT_REF: ref } = process.env;
if (!url || !service || !anon || !ref) throw new Error('SUPABASE_URL, SUPABASE_SERVICE_KEY, SUPABASE_ANON_KEY and PROJECT_REF are needed');
if (ref === PRODUCTION_REF || url.includes(PRODUCTION_REF)) throw new Error('Refusing to run against production');
const tag = (process.env.SIGNUP_TAG ?? 'local').replace(/[^a-z0-9]/gi, '').slice(0, 20) || 'local';
const email = `qa-belt+${tag}-${Date.now().toString(36)}@example.test`;

const auth = (key) => (key.startsWith('sb_') ? { apikey: key } : { apikey: key, Authorization: `Bearer ${key}` });
async function must(path, { method = 'GET', body, key = service } = {}) {
  const r = await stagingFetch(`${url}${path}`, {
    method, headers: { ...auth(key), 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }, `${method} ${path.split('?')[0]}`);
  if (!r.ok) throw callError(method, path, r);
  return r.data;
}

const user = await retryStep('Belt test member', () => must('/auth/v1/admin/users', { method: 'POST', body: { email, email_confirm: true } }));
if (!user?.id) throw new Error('No id for the belt test member');
const session = await retryStep('Belt member session', async () => {
  const link = await must('/auth/v1/admin/generate_link', { method: 'POST', body: { type: 'magiclink', email } });
  const tokenHash = link.hashed_token ?? link.properties?.hashed_token;
  if (!tokenHash) throw new Error('No sign-in token came back');
  const verified = await must('/auth/v1/verify', { method: 'POST', key: anon, body: { type: 'magiclink', token_hash: tokenHash } });
  if (!verified?.access_token) throw new Error('Verifying the sign-in token gave no session');
  return verified;
});
session.expires_at ??= Math.floor(Date.now() / 1000) + (session.expires_in ?? 3600);
mkdirSync('e2e/.auth', { recursive: true });
writeFileSync('e2e/.auth/belt.json', JSON.stringify({ email, userId: user.id }));
writeFileSync('e2e/.auth/fixture-belt.json', JSON.stringify(session));
console.log(`Belt test member ready (${email}).`);
