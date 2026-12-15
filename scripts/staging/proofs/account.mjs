// Staging proofs (#27, 12 Dec): a synthetic test account for the Reviewer. STAGING ONLY.
//
//   PROOF_MODE=create PROOF_EMAIL=qa-proof+N@example.test  makes the account (email confirmed, no
//                                                          email sent), as the move makes accounts
//   PROOF_MODE=code   PROOF_EMAIL=qa-proof+N@example.test  an existing test account's sign-in code
//
// Either way it asks the Auth admin API for an 8-digit sign-in code (6 until staging moves, A-07) (this sends no email) and writes
// { email, userId, code } to proof-account.json. It prints the address and id, never the code or a
// key: the workflow puts the code in the run's summary only, so the Reviewer can sign in as the test
// account. It refuses production and any address that isn't a qa-proof test address.
//
// Needs SUPABASE_URL, SUPABASE_SERVICE_KEY and PROJECT_REF.
import { writeFileSync } from 'node:fs';

const PRODUCTION_REF = 'hnrqxljywcecfucvtyrh';
export const PROOF_ADDRESS = /^qa-proof\+\d{1,6}@example\.test$/;

const { SUPABASE_URL: url, SUPABASE_SERVICE_KEY: service, PROJECT_REF: ref, PROOF_MODE: mode, PROOF_EMAIL: email } = process.env;
if (!url || !service || !ref) throw new Error('SUPABASE_URL, SUPABASE_SERVICE_KEY and PROJECT_REF are needed');
if (ref === PRODUCTION_REF || url.includes(PRODUCTION_REF)) throw new Error('Refusing to run against production');
if (!PROOF_ADDRESS.test(email ?? '')) throw new Error('PROOF_EMAIL must be a qa-proof+N@example.test address');
if (mode !== 'create' && mode !== 'code') throw new Error('PROOF_MODE must be create or code');

// New-style secret keys go in apikey only; legacy service_role JWTs in both headers.
const auth = service.startsWith('sb_') ? { apikey: service } : { apikey: service, Authorization: `Bearer ${service}` };

async function must(path, { method = 'GET', body } = {}) {
  const res = await fetch(`${url}${path}`, {
    method,
    headers: { ...auth, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(`${method} ${path.split('?')[0]} failed with HTTP ${res.status}: ${JSON.stringify(data?.msg ?? data?.message ?? data?.code ?? '')}`);
  return data;
}

let userId;
if (mode === 'create') {
  const user = await must('/auth/v1/admin/users', { method: 'POST', body: { email, email_confirm: true } });
  userId = user?.id;
}
const link = await must('/auth/v1/admin/generate_link', { method: 'POST', body: { type: 'magiclink', email } });
const code = link?.properties?.email_otp ?? link?.email_otp;
userId ??= link?.id ?? link?.user?.id;
if (!code || !/^(\d{8}|\d{6})$/.test(code) || !userId) throw new Error('No sign-in code came back for the test account');

writeFileSync('proof-account.json', JSON.stringify({ email, userId, code }));
console.log(`Staging test account ${mode === 'create' ? 'made' : 'found'}: ${email} (${userId}). Its sign-in code is in the run summary.`);
