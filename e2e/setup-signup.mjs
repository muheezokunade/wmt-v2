// Queue item 7 (#27, 12 Dec): a brand-new member signs up on every pull request. STAGING ONLY.
//
// Makes a fresh address (qa-signup+pr<N>-<time>@example.test) and asks the Auth admin API for its
// 8-digit sign-up code (6 until staging's auth settings show 8, A-07) (this sends no email). e2e/setup-signup.sql then makes a one-use, one-day
// invite to the WMT Space with the code this writes.
// Writes { email, code, invite, userId } to e2e/.auth/signup.json for e2e/signup.spec.ts, which
// signs up in the browser exactly as a new member would. e2e/cleanup-signup.mjs removes both.
//
// Needs SUPABASE_URL, SUPABASE_SERVICE_KEY and PROJECT_REF. Refuses production. Prints no code or key.
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { callError, retryStep, stagingFetch } from './helpers/staging-api.mjs';

const PRODUCTION_REF = 'hnrqxljywcecfucvtyrh';
const { SUPABASE_URL: url, SUPABASE_SERVICE_KEY: service, PROJECT_REF: ref } = process.env;
if (!url || !service || !ref) throw new Error('SUPABASE_URL, SUPABASE_SERVICE_KEY and PROJECT_REF are needed');
if (ref === PRODUCTION_REF || url.includes(PRODUCTION_REF)) throw new Error('Refusing to run against production');

const tag = (process.env.SIGNUP_TAG ?? 'local').replace(/[^a-z0-9]/gi, '').slice(0, 20) || 'local';
const email = `qa-signup+${tag}-${Date.now().toString(36)}@example.test`;
const auth = service.startsWith('sb_') ? { apikey: service } : { apikey: service, Authorization: `Bearer ${service}` };

// Staging can be slow while many previews run: e2e/helpers/staging-api.mjs retries a busy answer.
async function must(path, { method = 'GET', body, prefer } = {}) {
  const answer = await stagingFetch(`${url}${path}`, {
    method,
    headers: { ...auth, 'Content-Type': 'application/json', ...(prefer ? { Prefer: prefer } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  }, `${method} ${path.split('?')[0]}`);
  if (!answer.ok) throw callError(method, path, answer);
  return answer.data;
}

// A confirmed test account that never gets an email. If a busy gateway gave up after staging had
// already made it, the address is taken: an admin sign-in link for it (which sends nothing) gives
// back the same account.
async function confirmedAccount(address) {
  try {
    return await must('/auth/v1/admin/users', { method: 'POST', body: { email: address, email_confirm: true } });
  } catch (error) {
    if (error.status !== 422 && error.code !== 'email_exists') throw error;
    const link = await must('/auth/v1/admin/generate_link', { method: 'POST', body: { type: 'magiclink', email: address } });
    const user = link?.user ?? link;
    if (!user?.id || user.email !== address) throw error;
    return user;
  }
}

// A sign-up, as the app's "Send me a code" would make it, but the code comes back to us instead of
// going out by email. The password is random and thrown away: WMT has no passwords.
// Asking again for an unconfirmed address gives a new code, so a busy answer just asks again.
const link = await retryStep('Sign-up code', () => must('/auth/v1/admin/generate_link', {
  method: 'POST',
  body: { type: 'signup', email, password: randomBytes(24).toString('base64url') },
}));
const code = link?.properties?.email_otp ?? link?.email_otp;
const userId = link?.id ?? link?.user?.id;
// A-07 changeover: 8 digits, or 6 until auth-config has moved staging to 8.
if (!code || !/^(\d{8}|\d{6})$/.test(code)) throw new Error('The sign-up code is not 8 digits: the OTP length on staging is wrong');

// The invite itself is written by e2e/setup-signup.sql (psql), like the test member's membership:
// the service key has no table grants on staging.
const invite = `qa-signup-${tag}-${randomBytes(6).toString('hex')}`;

// D-11: a member moved from the old app. Their account exists before they ever sign in, made the
// way scripts/migration/create-accounts.mjs makes it (email confirmed, no email sent); their first
// sign-in is an ordinary email code. e2e/setup-moved.sql then gives them a family and records them
// in migration.id_map as the move does, which marks their welcome as from the old app.
const movedEmail = `qa-signup+${tag}m-${Date.now().toString(36)}@example.test`;
const movedUser = await retryStep('Moved test member', () => confirmedAccount(movedEmail));
const movedLink = await retryStep('Moved member code', () =>
  must('/auth/v1/admin/generate_link', { method: 'POST', body: { type: 'magiclink', email: movedEmail } }));
const movedCode = movedLink?.properties?.email_otp ?? movedLink?.email_otp;
const movedId = movedUser?.id ?? movedLink?.id ?? movedLink?.user?.id;
if (!movedCode || !/^(\d{8}|\d{6})$/.test(movedCode) || !movedId) throw new Error('No sign-in code for the moved test member');

// D-13: a family of two for the family thread, nudge and quiet-alert test. Zaynab signs in (a code
// like any member's); Hafsa never does, and is quiet. e2e/setup-family.sql sets them up.
async function account(suffix, withCode) {
  const address = `qa-signup+${tag}${suffix}-${Date.now().toString(36)}@example.test`;
  const user = await retryStep('Family test member', () => confirmedAccount(address));
  if (!withCode) return { email: address, userId: user.id };
  const sent = await retryStep('Family member code', () =>
    must('/auth/v1/admin/generate_link', { method: 'POST', body: { type: 'magiclink', email: address } }));
  const otp = sent?.properties?.email_otp ?? sent?.email_otp;
  if (!otp || !/^(\d{8}|\d{6})$/.test(otp)) throw new Error('No sign-in code for a family test member');
  return { email: address, code: otp, userId: user.id };
}
const family = { member: await account('f', true), quiet: await account('q', false) };

mkdirSync('e2e/.auth', { recursive: true });
writeFileSync('e2e/.auth/signup.json', JSON.stringify({ email, code, invite, userId,
  moved: { email: movedEmail, code: movedCode, userId: movedId }, family }));
console.log(`Fresh sign-up ready on staging (${email}); its code and invite are saved for Playwright.`);
