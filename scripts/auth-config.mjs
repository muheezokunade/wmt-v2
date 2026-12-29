#!/usr/bin/env node
// F-12: keep Supabase Auth's email settings in the repo (supabase/auth.json + supabase/templates).
//
//   node scripts/auth-config.mjs check   compare a project with the repo; print what differs
//   node scripts/auth-config.mjs apply   write the repo's settings to the project, then re-check
//   node scripts/auth-config.mjs health  fail when sign-in is broken: the email settings differ from
//                                        the repo, sign-ups are off, or Google is off or has no
//                                        client ID or secret (only yes/no is printed, never a value)
//
// Needs SUPABASE_ACCESS_TOKEN and PROJECT_REF. Only the keys in auth.json are read or written;
// SMTP host, user and password stay in the dashboard. Of those, only which known service sends the emails is printed.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const mode = process.argv[2];
const token = process.env.SUPABASE_ACCESS_TOKEN;
const ref = process.env.PROJECT_REF;

if (!['check', 'apply', 'health'].includes(mode ?? '')) {
  console.error('Usage: node scripts/auth-config.mjs check|apply|health');
  process.exit(2);
}
if (!token || !ref) {
  console.error('SUPABASE_ACCESS_TOKEN and PROJECT_REF are required.');
  process.exit(2);
}

/** The settings from supabase/auth.json, with "@templates/x.html" replaced by the file's text. */
export function desiredSettings() {
  const raw = JSON.parse(readFileSync(join(root, 'supabase', 'auth.json'), 'utf8'));
  delete raw._comment;
  // F-12. Keep the repo default until the staging allowance is approved under F-06.
  const hourly = process.env.STAGING_EMAILS_PER_HOUR;
  if (hourly) {
    if (!/^[1-9][0-9]*$/.test(hourly) || !Number.isSafeInteger(Number(hourly))) {
      throw new Error('STAGING_EMAILS_PER_HOUR must be a positive whole number');
    }
    raw.rate_limit_email_sent = Number(hourly);
  }
  // ONE-NIGHT (Muheez, 29 Dec): for a big evening, more people may share one internet address. Only by hand, only this
  // number, and only these two limits; the next ordinary run puts back the repo's 30.
  const perAddress = process.env.CODES_PER_ADDRESS;
  if (perAddress && perAddress !== '30') {
    if (perAddress !== '150') throw new Error('CODES_PER_ADDRESS must be 30 or 150');
    raw.rate_limit_otp = 150;
    raw.rate_limit_verify = 150;
  }
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'string' && value.startsWith('@')) {
      raw[key] = readFileSync(join(root, 'supabase', value.slice(1)), 'utf8');
    }
  }
  return raw;
}

const api = (path, init = {}) =>
  fetch(`https://api.supabase.com/v1/projects/${ref}/${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  });

const short = (value) =>
  typeof value === 'string' && value.length > 60
    ? `${value.length} chars, sha256 ${createHash('sha256').update(value).digest('hex').slice(0, 12)}`
    : JSON.stringify(value);

async function current() {
  const response = await api('config/auth');
  if (!response.ok) throw new Error(`Reading auth settings failed: HTTP ${response.status}`);
  return response.json();
}

/** SESS-01: a session limit that was never set can come back as null, which is off, the same as 0. */
const LIMITS = ['sessions_timebox', 'sessions_inactivity_timeout'];

function differences(want, have) {
  return Object.keys(want).filter((key) => want[key] !== (LIMITS.includes(key) && have[key] === null ? 0 : have[key]));
}

const want = desiredSettings();
const before = await current();
const changed = differences(want, before);

console.log(`Project ${ref}: ${Object.keys(want).length} settings kept in the repo.`);
for (const key of Object.keys(want)) {
  const same = !changed.includes(key);
  console.log(`  ${same ? 'same   ' : 'differs'} ${key}${same ? '' : `: ${short(before[key])} -> ${short(want[key])}`}`);
}

// Kept in the dashboard, so only reported: which service sends the codes, and whether Auth asks for a robot check.
const host = String(before.smtp_host ?? '').toLowerCase();
const sender = !host ? 'Supabase itself' : /(^|\.)(brevo|sendinblue)\.com$/.test(host) ? 'Brevo' : /(^|\.)resend\.com$/.test(host) ? 'Resend' : 'another service';
console.log(`  now     the sign-in emails go through ${sender}`);
console.log(`  now     the robot check on sign-in is ${before.security_captcha_enabled === true ? 'on' : before.security_captcha_enabled === false ? 'off' : 'not known'}`);

if (mode === 'health') {
  // #27 item 6/7 (6 Dec): sign-in broke without any repo change. Say so loudly instead of waiting
  // for a member to find it. Values are never printed: only whether each one is set.
  const set = (value) => typeof value === 'string' && value.trim().length > 0;
  const checks = [
    // A PR that changes the templates can't match staging until it merges (#185 follow-up).
    ['the sign-in email settings match the repo', process.env.SKIP_TEMPLATE_MATCH === '1' || changed.length === 0],
    // Queue item 7: our sign-in code email, never Supabase's default "sign-in link".
    ['the sign-in email sends the sign-in code', typeof before.mailer_templates_magic_link_content === 'string'
      && before.mailer_templates_magic_link_content.includes('{{ .Token }}')
      && !before.mailer_templates_magic_link_content.includes('{{ .ConfirmationURL }}')],
    // A-07: 8-digit codes. A pull request that changes the length can't match staging until it merges.
    [`codes are ${want.mailer_otp_length} digits`, before.mailer_otp_length === want.mailer_otp_length
      || (process.env.SKIP_TEMPLATE_MATCH === '1' && changed.includes('mailer_otp_length'))],
    // SESS-01: either limit would sign members out, whatever the app does.
    ['members stay signed in (no session time limit)', !before.sessions_timebox && !before.sessions_inactivity_timeout],
    ['new members can sign up', before.disable_signup === false],
    ['email sign-in is on', before.external_email_enabled === true],
    ['Google sign-in is on', before.external_google_enabled === true],
    ['Google has a client ID', set(before.external_google_client_id)],
    ['Google has a client secret', set(before.external_google_secret)],
  ];
  for (const [what, ok] of checks) console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${what}`);
  const failed = checks.filter(([, ok]) => !ok).map(([what]) => what);
  if (failed.length) {
    console.error(`::error::Sign-in on ${ref} is not healthy: ${failed.join('; ')}.`);
    process.exit(1);
  }
  console.log(`Sign-in on ${ref} looks healthy.`);
  process.exit(0);
}

if (mode === 'check') {
  if (changed.length) console.log(`::notice::${changed.length} setting(s) would change on ${ref} when this is applied.`);
  process.exit(0);
}

if (!changed.length) {
  console.log('Nothing to change.');
  process.exit(0);
}

const patch = Object.fromEntries(changed.map((key) => [key, want[key]]));
const response = await api('config/auth', { method: 'PATCH', body: JSON.stringify(patch) });
if (!response.ok) {
  console.error(`::error::Updating auth settings failed: HTTP ${response.status}`);
  process.exit(1);
}
const left = differences(want, await current());
if (left.length) {
  console.error(`::error::Still different after the update: ${left.join(', ')}`);
  process.exit(1);
}
console.log(`Applied ${changed.length} setting(s) to ${ref}: ${changed.join(', ')}.`);
