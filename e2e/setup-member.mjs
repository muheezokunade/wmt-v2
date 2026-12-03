// QA-01: the staging test member for the end-to-end checks. STAGING ONLY.
//
// Makes (or finds) qa-e2e@example.test on the staging project with the service key, gives them a
// profile, a WMT membership and one goal with three daily actions from today, then signs them in
// without sending any email (an admin-generated sign-in link, verified directly) and writes the
// session to e2e/.auth/session.json for Playwright. Safe to run again: it reuses what exists.
//
// Needs SUPABASE_URL, SUPABASE_SERVICE_KEY, SUPABASE_ANON_KEY and PROJECT_REF. Refuses production.
import { mkdirSync, writeFileSync } from 'node:fs';

const PRODUCTION_REF = 'hnrqxljywcecfucvtyrh';
const EMAIL = 'qa-e2e@example.test';
const { SUPABASE_URL: url, SUPABASE_SERVICE_KEY: service, SUPABASE_ANON_KEY: anon, PROJECT_REF: ref } = process.env;

if (!url || !service || !anon || !ref) throw new Error('SUPABASE_URL, SUPABASE_SERVICE_KEY, SUPABASE_ANON_KEY and PROJECT_REF are needed');
if (ref === PRODUCTION_REF || url.includes(PRODUCTION_REF)) throw new Error('Refusing to run against production');

// New-style secret keys go in apikey only; legacy service_role JWTs in both headers.
const auth = (key) => (key.startsWith('sb_') ? { apikey: key } : { apikey: key, Authorization: `Bearer ${key}` });

async function call(path, { method = 'GET', body, key = service, prefer } = {}) {
  const res = await fetch(`${url}${path}`, {
    method,
    headers: { ...auth(key), 'Content-Type': 'application/json', ...(prefer ? { Prefer: prefer } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  return { ok: res.ok, status: res.status, data };
}

async function must(path, opts) {
  const r = await call(path, opts);
  if (!r.ok) throw new Error(`${opts?.method ?? 'GET'} ${path.split('?')[0]} failed with HTTP ${r.status}: ${JSON.stringify(r.data?.message ?? r.data?.msg ?? r.data?.code ?? '')}`);
  return r.data;
}

// The member's local date (Africa/Lagos), as the app and the day engine see it.
const lagos = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const month = `${lagos.slice(0, 8)}01`;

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
const id = user.id;

// 2. Profile: name, 18+, Lagos, family visibility. Brother/Sister only if not set (DEC-33).
await must(`/rest/v1/profiles?id=eq.${id}`, {
  method: 'PATCH',
  body: { first_name: 'Quinn', adult_confirmed_at: new Date().toISOString(), time_zone: 'Africa/Lagos', family_visibility_at: new Date().toISOString() },
});
await must(`/rest/v1/profiles?id=eq.${id}&gender=is.null`, { method: 'PATCH', body: { gender: 'sister' } });

// 3. A member of the WMT Space.
const [space] = await must('/rest/v1/spaces?slug=eq.wmt&select=id');
if (!space) throw new Error('The WMT Space is missing on staging');
await must('/rest/v1/memberships?on_conflict=user_id,space_id', {
  method: 'POST',
  body: { space_id: space.id, user_id: id, role: 'member', status: 'active' },
  prefer: 'resolution=merge-duplicates,return=minimal',
});

// 4. One goal this month with three daily actions (one MUST), from today.
const goals = await must(`/rest/v1/goals?owner_id=eq.${id}&month=eq.${month}&select=id`);
if (goals.length === 0) {
  const [goal] = await must('/rest/v1/goals?select=id', {
    method: 'POST',
    prefer: 'return=representation',
    body: { space_id: space.id, owner_id: id, month, pillar: 'faith', title: 'Pray all five on time', why: 'Salah first',
            target_value: 150, target_unit: 'prayers on time' },
  });
  await must('/rest/v1/tasks', {
    method: 'POST',
    prefer: 'return=minimal',
    body: [
      { space_id: space.id, owner_id: id, goal_id: goal.id, title: 'Pray Fajr on time', anchor: 'at_time', at_time: '05:20', must: true, effective_from: lagos },
      { space_id: space.id, owner_id: id, goal_id: goal.id, title: "Read 2 pages of Qur'an", anchor: 'after_fajr', effective_from: lagos },
      { space_id: space.id, owner_id: id, goal_id: goal.id, title: 'Walk 6,000 steps', anchor: 'evening', effective_from: lagos },
    ],
  });
}

// 5. A session without email: an admin sign-in link, verified directly.
const link = await must('/auth/v1/admin/generate_link', { method: 'POST', body: { type: 'magiclink', email: EMAIL } });
const tokenHash = link.hashed_token ?? link.properties?.hashed_token;
if (!tokenHash) throw new Error('No sign-in token came back');
const session = await must('/auth/v1/verify', { method: 'POST', key: anon, body: { type: 'magiclink', token_hash: tokenHash } });
if (!session?.access_token) throw new Error('Verifying the sign-in token gave no session');
session.expires_at ??= Math.floor(Date.now() / 1000) + (session.expires_in ?? 3600);

mkdirSync('e2e/.auth', { recursive: true });
writeFileSync('e2e/.auth/session.json', JSON.stringify(session));
console.log(`Staging test member ready (${EMAIL}); goal for ${month}; session saved for Playwright.`);
