// Removes the fresh sign-up member and their invite after the run (see e2e/setup-signup.mjs). STAGING ONLY.
import { existsSync, readFileSync } from 'node:fs';
import { stagingFetch } from './helpers/staging-api.mjs';

const PRODUCTION_REF = 'hnrqxljywcecfucvtyrh';
const { SUPABASE_URL: url, SUPABASE_SERVICE_KEY: service, PROJECT_REF: ref } = process.env;
if (!url || !service || !ref || ref === PRODUCTION_REF || url.includes(PRODUCTION_REF)) process.exit(0);
const auth = service.startsWith('sb_') ? { apikey: service } : { apikey: service, Authorization: `Bearer ${service}` };
const call = (path, method) => fetch(`${url}${path}`, { method, headers: { ...auth, 'Content-Type': 'application/json' } });
// Listing is retried while staging is busy (e2e/helpers/staging-api.mjs). Deletes aren't: on 12 Dec
// one of the run's own members answered HTTP 500 three times in a row, which looks like a refusal
// rather than a busy gateway, and anything left is caught by a later run's day-old sweep.
const list = (path) =>
  stagingFetch(`${url}${path}`, { method: 'GET', headers: { ...auth, 'Content-Type': 'application/json' } }, 'GET /auth/v1/admin/users');
const TEST_ADDRESS = /^qa-signup\+[a-z0-9]+-[a-z0-9]+@example\.test$/i;

// Anything a failed run left behind: sign-up test members older than a day.
const listed = await list('/auth/v1/admin/users?page=1&per_page=1000');
const users = listed.ok ? (listed.data?.users ?? []) : [];
let stale = 0;
for (const user of users) {
  if (TEST_ADDRESS.test(user.email ?? '') && Date.parse(user.created_at) < Date.now() - 86_400_000) {
    await call(`/auth/v1/admin/users/${encodeURIComponent(user.id)}`, 'DELETE');
    stale += 1;
  }
}
if (stale) console.log(`Removed ${stale} sign-up test member(s) left by earlier runs.`);

if (!existsSync('e2e/.auth/signup.json')) process.exit(0);
const { email, userId, moved, family } = JSON.parse(readFileSync('e2e/.auth/signup.json', 'utf8'));
if (!TEST_ADDRESS.test(email)) throw new Error('Not a sign-up test address');

if (userId) await call(`/auth/v1/admin/users/${encodeURIComponent(userId)}`, 'DELETE');
// D-11 and D-13: the moved test member and the family pair, too (their families and id_map row:
// e2e/cleanup-signup.sql).
for (const other of [moved, family?.member, family?.quiet]) {
  if (other?.userId && TEST_ADDRESS.test(other.email ?? '')) await call(`/auth/v1/admin/users/${encodeURIComponent(other.userId)}`, 'DELETE');
}
console.log(`Removed the sign-up test member (${email}); e2e/cleanup-signup.sql removes the invite.`);
