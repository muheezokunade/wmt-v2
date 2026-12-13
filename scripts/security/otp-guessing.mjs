// A-07 (#336), OTP: is there any limit on wrong sign-in codes for one ADDRESS (not one caller)?
// LOCAL Supabase stack only (refuses any URL that isn't 127.0.0.1 or localhost); a synthetic address;
// the code comes from Auth's own admin API, so no email is sent.
//   1. Mint a real code for the address.
//   2. Send N wrong codes for that address, spread across made-up caller addresses.
//   3. Send the real code. If it still signs in, nothing counted the wrong tries against the address.
const { SUPABASE_URL: url, ANON_KEY: anonKey, SERVICE_KEY: serviceKey } = process.env;
if (!url || !anonKey || !serviceKey) throw new Error('SUPABASE_URL, ANON_KEY and SERVICE_KEY are needed');
if (!['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) throw new Error('Local stack only');
const N = Number(process.env.WRONG_TRIES ?? 200);

const auth = (key) => (key.startsWith('sb_') ? { apikey: key } : { apikey: key, Authorization: `Bearer ${key}` });
async function post(path, body, key, extra = {}) {
  const res = await fetch(`${url}${path}`, {
    method: 'POST',
    headers: { ...auth(key), 'Content-Type': 'application/json', ...extra },
    body: JSON.stringify(body),
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}

const email = `qa-a07-otp-${Date.now().toString(36)}@example.test`;
const link = await post('/auth/v1/admin/generate_link', { type: 'magiclink', email }, serviceKey);
if (link.status !== 200) {
  // A new address: create it first, then mint the code.
  await post('/auth/v1/admin/users', { email, email_confirm: true }, serviceKey);
}
const minted = link.status === 200 ? link : await post('/auth/v1/admin/generate_link', { type: 'magiclink', email }, serviceKey);
const code = minted.json?.email_otp ?? minted.json?.properties?.email_otp;
if (!code) throw new Error(`no code minted: HTTP ${minted.status}`);
console.log(`# code length ${code.length}`);

let refused = 0;
let firstRefusal = 0;
for (let i = 1; i <= N; i += 1) {
  let wrong = String((Number(code) + i) % 10 ** code.length).padStart(code.length, '0');
  if (wrong === code) wrong = String((Number(code) + N + 1) % 10 ** code.length).padStart(code.length, '0');
  const ip = `203.0.113.${(i % 250) + 1}`;   // TEST-NET-3: made-up caller addresses
  const r = await post('/auth/v1/verify', { type: 'email', email, token: wrong }, anonKey,
    { 'X-Forwarded-For': ip, 'X-Real-IP': ip, 'CF-Connecting-IP': ip });
  if (r.status === 429 || /lock|too many/i.test(JSON.stringify(r.json))) {
    refused += 1;
    if (!firstRefusal) firstRefusal = i;
  }
}
const right = await post('/auth/v1/verify', { type: 'email', email, token: code }, anonKey);
console.log(`# ${N} wrong codes for one address: ${refused} refused${firstRefusal ? `, first at try ${firstRefusal}` : ''}`);
console.log(`# then the real code: HTTP ${right.status}${right.json?.access_token ? ' (signed in)' : ''}`);
const lockedOut = !right.json?.access_token;
console.log(lockedOut ? 'ok - the address was protected after the wrong tries' : 'not ok - the real code still signs in after the wrong tries');
process.exit(lockedOut ? 0 : 1);
