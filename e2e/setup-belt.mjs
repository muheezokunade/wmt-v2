// G-04: "a member crossing 4,000 XP is promoted to Green at once, with the celebration and certificate".
// LOCAL SUPABASE ONLY (the runner's throwaway one, .github/workflows/e2e-local.yml): makes a fresh
// synthetic member, qa-belt+<tag>-<time>@example.test, with a confirmed email and nothing sent, and signs
// them in like e2e/setup-member.mjs. A belt is never taken away, so each run needs a member who has never
// been Green. e2e/setup-belt.sql then puts them at 3,995 XP, and e2e/belt.spec.ts closes their day (+5 XP).
//   Writes e2e/.auth/belt.json { email, userId } and the session e2e/.auth/fixture-belt.json.
// Needs SUPABASE_URL, SUPABASE_SERVICE_KEY and SUPABASE_ANON_KEY. Refuses anything that isn't on this machine.
import { mkdirSync, writeFileSync } from 'node:fs';
import { callError, retryStep, stagingFetch } from './helpers/staging-api.mjs';

const { SUPABASE_URL: url, SUPABASE_SERVICE_KEY: service, SUPABASE_ANON_KEY: anon } = process.env;
if (!url || !service || !anon) throw new Error('SUPABASE_URL, SUPABASE_SERVICE_KEY and SUPABASE_ANON_KEY are needed');
if (!['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) throw new Error('The belt test member is for a local Supabase only');
// A kind of test member: belt (G-04), time (D-20, asks for more time), timeowner (D-20, the owner who answers)
// or space (MT-01, who has no Space yet and starts one).
const kind = process.argv[2] ?? 'belt';
if (!['belt', 'time', 'timeowner', 'space'].includes(kind)) throw new Error('Unknown kind of test member');
const tag = (process.env.SIGNUP_TAG ?? 'local').replace(/[^a-z0-9]/gi, '').slice(0, 20) || 'local';
const email = `qa-${kind}+${tag}-${Date.now().toString(36)}@example.test`;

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
writeFileSync(`e2e/.auth/${kind}.json`, JSON.stringify({ email, userId: user.id }));
writeFileSync(`e2e/.auth/fixture-${kind}.json`, JSON.stringify(session));
console.log(`Test member ready (${email}).`);
