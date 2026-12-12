// Daily on STAGING (#27, 12 Dec, Reviewer): e2e test members pile up (one per pull request) and so
// do their missed-day items, which buried the admin queue (348 items, mostly "Quinn"). This removes
// the per-PR test members nobody has signed in as for a day (keep the last day), with everything
// of theirs (the account's rows cascade). e2e/setup-member.mjs makes a PR's member again on its
// next run. Counts only in the log. DRY_RUN=1 (pull requests) only reports.
const PRODUCTION_REF = 'hnrqxljywcecfucvtyrh';
const { SUPABASE_URL: url, SUPABASE_SERVICE_KEY: service, PROJECT_REF: ref, DRY_RUN } = process.env;
if (!url || !service || !ref) throw new Error('SUPABASE_URL, SUPABASE_SERVICE_KEY and PROJECT_REF are needed');
if (ref !== 'ymyijyrbcnudogecvacd' || url !== 'https://ymyijyrbcnudogecvacd.supabase.co' || ref === PRODUCTION_REF) throw new Error('Refusing to run against production');

const PER_PR = /^qa-e2e\+pr\d+(-r\d+-a\d+(-miss[01])?)?@example\.test$/i;   // never the shared qa-e2e@example.test
const DAY = 24 * 60 * 60 * 1000;
const headers = service.startsWith('sb_') ? { apikey: service } : { apikey: service, Authorization: `Bearer ${service}` };

async function listUsers() {
  const all = [];
  for (let page = 1; page <= 20; page += 1) {
    const res = await fetch(`${url}/auth/v1/admin/users?page=${page}&per_page=1000`, { headers });
    if (!res.ok) throw new Error(`Listing users failed with HTTP ${res.status}`);
    const users = (await res.json()).users ?? [];
    all.push(...users);
    if (users.length < 1000) break;
  }
  return all;
}

// The notify Worker calls claim_notifications through the API with this key. A deliberately bad
// argument proves the key and the grant reach it without claiming anything: 400 is good, 401/403
// means the Worker can't send (12 Dec: 148 old notifications still queued after sending went on).
const probe = await fetch(`${url}/rest/v1/rpc/claim_notifications`, {
  method: 'POST',
  headers: { ...headers, 'Content-Type': 'application/json' },
  body: JSON.stringify({ p_limit: 'not-a-number' }),
});
console.log(`Sender's API call with the service key: HTTP ${probe.status} (400 = reaches the function; 401/403/404 = it can't).`);

const now = Date.now();
const testMembers = (await listUsers()).filter((u) => PER_PR.test(u.email ?? ''));
const stale = testMembers.filter((u) => now - Date.parse(u.last_sign_in_at ?? u.created_at) > DAY);
console.log(`Per-PR test members: ${testMembers.length}; not signed in for a day: ${stale.length}.`);
if (DRY_RUN === '1') {
  console.log('Dry run (pull request): nothing removed.');
  process.exit(0);
}
let removed = 0;
for (const user of stale) {
  const res = await fetch(`${url}/auth/v1/admin/users/${encodeURIComponent(user.id)}`, { method: 'DELETE', headers });
  if (res.ok) removed += 1;
  else console.log(`::warning::One test member could not be removed (HTTP ${res.status}).`);
}
console.log(`Removed ${removed} test member(s) and everything of theirs.`);
