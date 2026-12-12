// Queue item 7 (#27, 12 Dec): a brand-new member signs up on every pull request. STAGING ONLY.
//
// Makes a fresh address (qa-signup+pr<N>-<time>@example.test), asks the Auth admin API for its
// 6-digit sign-up code (this sends no email), and makes a one-use, one-day invite to the WMT Space.
// Writes { email, code, invite, userId } to e2e/.auth/signup.json for e2e/signup.spec.ts, which
// signs up in the browser exactly as a new member would. e2e/cleanup-signup.mjs removes both.
//
// Needs SUPABASE_URL, SUPABASE_SERVICE_KEY and PROJECT_REF. Refuses production. Prints no code or key.
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';

const PRODUCTION_REF = 'hnrqxljywcecfucvtyrh';
const { SUPABASE_URL: url, SUPABASE_SERVICE_KEY: service, PROJECT_REF: ref } = process.env;
if (!url || !service || !ref) throw new Error('SUPABASE_URL, SUPABASE_SERVICE_KEY and PROJECT_REF are needed');
if (ref === PRODUCTION_REF || url.includes(PRODUCTION_REF)) throw new Error('Refusing to run against production');

const tag = (process.env.SIGNUP_TAG ?? 'local').replace(/[^a-z0-9]/gi, '').slice(0, 20) || 'local';
const email = `qa-signup+${tag}-${Date.now().toString(36)}@example.test`;
const auth = service.startsWith('sb_') ? { apikey: service } : { apikey: service, Authorization: `Bearer ${service}` };

async function must(path, { method = 'GET', body, prefer } = {}) {
  const res = await fetch(`${url}${path}`, {
    method,
    headers: { ...auth, 'Content-Type': 'application/json', ...(prefer ? { Prefer: prefer } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(`${method} ${path.split('?')[0]} failed with HTTP ${res.status}: ${JSON.stringify(data?.msg ?? data?.message ?? data?.code ?? '')}`);
  return data;
}

// A sign-up, as the app's "Send me a code" would make it, but the code comes back to us instead of
// going out by email. The password is random and thrown away: WMT has no passwords.
const link = await must('/auth/v1/admin/generate_link', {
  method: 'POST',
  body: { type: 'signup', email, password: randomBytes(24).toString('base64url') },
});
const code = link?.properties?.email_otp ?? link?.email_otp;
const userId = link?.id ?? link?.user?.id;
if (!code || !/^\d{6}$/.test(code)) throw new Error('The sign-up code is not 6 digits: the OTP length on staging is wrong');

const [space] = await must('/rest/v1/spaces?slug=eq.wmt&select=id');
if (!space?.id) throw new Error('No WMT Space on staging');
const invite = `qa-signup-${tag}-${randomBytes(6).toString('hex')}`;
await must('/rest/v1/invites', {
  method: 'POST',
  prefer: 'return=minimal',
  body: { space_id: space.id, code: invite, max_uses: 1, expires_at: new Date(Date.now() + 86_400_000).toISOString() },
});

mkdirSync('e2e/.auth', { recursive: true });
writeFileSync('e2e/.auth/signup.json', JSON.stringify({ email, code, invite, userId }));
console.log(`Fresh sign-up ready on staging (${email}); its code and invite are saved for Playwright.`);
