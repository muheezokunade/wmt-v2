// Staging fixtures (#27, 12 Dec): makes the four fixture accounts if they don't exist yet, and gets
// each an 8-digit sign-in code (6 until staging moves, A-07) from the Auth admin API (this sends no email). STAGING ONLY.
//
// Writes fixture-accounts.json: [{ kind, email, userId, code }]. Prints addresses and ids only, never
// a code or a key: the workflow puts the codes in the run's summary, so the Reviewer can sign in.
// Refuses production and any address that isn't wmt-staging-<name>@example.test.
//
// Needs SUPABASE_URL, SUPABASE_SERVICE_KEY and PROJECT_REF.
import { writeFileSync } from 'node:fs';

const PRODUCTION_REF = 'hnrqxljywcecfucvtyrh';
export const FIXTURE_ADDRESS = /^wmt-staging-[a-z0-9-]+@example\.test$/;
export const FIXTURES = ['renew', 'replay', 'trial', 'story'].map((kind) => ({ kind, email: `wmt-staging-${kind}@example.test` }));

const { SUPABASE_URL: url, SUPABASE_SERVICE_KEY: service, PROJECT_REF: ref } = process.env;
if (!url || !service || !ref) throw new Error('SUPABASE_URL, SUPABASE_SERVICE_KEY and PROJECT_REF are needed');
if (ref === PRODUCTION_REF || url.includes(PRODUCTION_REF)) throw new Error('Refusing to run against production');

// New-style secret keys go in apikey only; legacy service_role JWTs in both headers.
const auth = service.startsWith('sb_') ? { apikey: service } : { apikey: service, Authorization: `Bearer ${service}` };

async function call(path, body) {
  const res = await fetch(`${url}${path}`, { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const text = await res.text();
  return { ok: res.ok, status: res.status, data: text ? JSON.parse(text) : null };
}

const out = [];
for (const { kind, email } of FIXTURES) {
  if (!FIXTURE_ADDRESS.test(email)) throw new Error('Not a fixture address');
  const made = await call('/auth/v1/admin/users', { email, email_confirm: true });
  // 422 (or 400 on older Auth): the account is already there, which is fine.
  if (!made.ok && made.status !== 422 && made.status !== 400) throw new Error(`Making the ${kind} account failed with HTTP ${made.status}`);
  const link = await call('/auth/v1/admin/generate_link', { type: 'magiclink', email });
  if (!link.ok) throw new Error(`A sign-in code for ${kind} failed with HTTP ${link.status}`);
  const code = link.data?.properties?.email_otp ?? link.data?.email_otp;
  const userId = made.data?.id ?? link.data?.id ?? link.data?.user?.id;
  if (!code || !/^(\d{8}|\d{6})$/.test(code) || !userId) throw new Error(`No sign-in code came back for ${kind}`);
  out.push({ kind, email, userId, code });
  console.log(`Fixture account ${made.ok ? 'made' : 'found'}: ${kind} ${email} (${userId}).`);
}
writeFileSync('fixture-accounts.json', JSON.stringify(out));
