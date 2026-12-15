// G-02: a Playwright session for one of the synthetic staging fixtures (staging-fixtures.yml), so an e2e
// can check a screen that needs that fixture's state (Storyfix: a QA season finisher, e2e/setup-season.sql).
// STAGING ONLY. Signs in without sending any email (an admin sign-in link, verified directly), like
// e2e/setup-member.mjs. Only the fixture addresses below; the account must already exist (never made here).
//   node e2e/setup-fixture-session.mjs story   -> e2e/.auth/fixture-story.json
// Needs SUPABASE_URL, SUPABASE_SERVICE_KEY, SUPABASE_ANON_KEY and PROJECT_REF. Refuses production.
import { mkdirSync, writeFileSync } from 'node:fs';
import { callError, retryStep, stagingFetch } from './helpers/staging-api.mjs';

const FIXTURES = { story: 'wmt-staging-story@example.test' };
const PRODUCTION_REF = 'hnrqxljywcecfucvtyrh';
const kind = process.argv[2];
const email = FIXTURES[kind];
if (!email) throw new Error(`Unknown fixture "${kind}" (one of: ${Object.keys(FIXTURES).join(', ')})`);
const { SUPABASE_URL: url, SUPABASE_SERVICE_KEY: service, SUPABASE_ANON_KEY: anon, PROJECT_REF: ref } = process.env;
if (!url || !service || !anon || !ref) throw new Error('SUPABASE_URL, SUPABASE_SERVICE_KEY, SUPABASE_ANON_KEY and PROJECT_REF are needed');
if (ref === PRODUCTION_REF || url.includes(PRODUCTION_REF)) throw new Error('Refusing to run against production');

const auth = (key) => (key.startsWith('sb_') ? { apikey: key } : { apikey: key, Authorization: `Bearer ${key}` });
async function must(path, { method = 'GET', body, key = service } = {}) {
  const r = await stagingFetch(`${url}${path}`, {
    method, headers: { ...auth(key), 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }, `${method} ${path.split('?')[0]}`);
  if (!r.ok) throw callError(method, path, r);
  return r.data;
}

const session = await retryStep(`Fixture session (${kind})`, async () => {
  const link = await must('/auth/v1/admin/generate_link', { method: 'POST', body: { type: 'magiclink', email } });
  const tokenHash = link.hashed_token ?? link.properties?.hashed_token;
  if (!tokenHash) throw new Error('No sign-in token came back');
  const verified = await must('/auth/v1/verify', { method: 'POST', key: anon, body: { type: 'magiclink', token_hash: tokenHash } });
  if (!verified?.access_token) throw new Error('Verifying the sign-in token gave no session');
  return verified;
});
session.expires_at ??= Math.floor(Date.now() / 1000) + (session.expires_in ?? 3600);
mkdirSync('e2e/.auth', { recursive: true });
writeFileSync(`e2e/.auth/fixture-${kind}.json`, JSON.stringify(session));
console.log(`Fixture ${kind} session saved for Playwright.`);
