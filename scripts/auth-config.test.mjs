import { test } from 'vitest';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

// No network or credentials. Compare only, using a synthetic project with no settings.
function compare(limit) {
  const result = spawnSync(process.execPath, [
    '--import', 'data:text/javascript,globalThis.fetch=async()=>new Response("{}")',
    'scripts/auth-config.mjs', 'check',
  ], {
    encoding: 'utf8',
    env: { PROJECT_REF: 'fixture', SUPABASE_ACCESS_TOKEN: 'fixture', STAGING_EMAILS_PER_HOUR: limit },
  });
  assert.ifError(result.error);
  return result;
}

test('uses the repo default until an hourly allowance is specified', () => {
  assert.match(compare('').stdout, /rate_limit_email_sent: undefined -> 250\n/);
  assert.match(compare('125').stdout, /rate_limit_email_sent: undefined -> 125\n/);
});

test('rejects invalid allowances before comparing settings', () => {
  for (const limit of ['0', '-1', '1.5', '12x', '9007199254740992']) {
    const result = compare(limit);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /STAGING_EMAILS_PER_HOUR/);
  }
});

// A-07: Supabase sends 8-digit email sign-in codes. The admin authenticator (TOTP) code stays 6.
test('A-07: the repo asks Supabase for 8-digit sign-in codes, locally and on staging and production', () => {
  assert.equal(JSON.parse(readFileSync('supabase/auth.json', 'utf8')).mailer_otp_length, 8);
  const email = readFileSync('supabase/config.toml', 'utf8').split(/^\[auth\.email\]$/m)[1].split(/^\[/m)[0];
  assert.match(email, /^otp_length = 8\b/m);
});

test('A-07: the sign-in health check wants 8 digits', () => {
  const settings = JSON.stringify({ mailer_otp_length: 8 });
  const result = spawnSync(process.execPath, [
    '--import', `data:text/javascript,globalThis.fetch=async()=>new Response(${encodeURIComponent(JSON.stringify(settings))})`,
    'scripts/auth-config.mjs', 'health',
  ], { encoding: 'utf8', env: { PROJECT_REF: 'fixture', SUPABASE_ACCESS_TOKEN: 'fixture', STAGING_EMAILS_PER_HOUR: '' } });
  assert.ifError(result.error);
  assert.match(result.stdout, /ok {3}codes are 8 digits/);
});

// SESS-01 (Muheez, 17 Dec): members stay signed in until they sign out, so neither limit may be on.
function against(mode, settings) {
  return spawnSync(process.execPath, [
    '--import', `data:text/javascript,globalThis.fetch=async()=>new Response(${encodeURIComponent(JSON.stringify(JSON.stringify(settings)))})`,
    'scripts/auth-config.mjs', mode,
  ], { encoding: 'utf8', env: { PROJECT_REF: 'fixture', SUPABASE_ACCESS_TOKEN: 'fixture', STAGING_EMAILS_PER_HOUR: '', SKIP_TEMPLATE_MATCH: '1' } });
}

test('SESS-01: the repo keeps both session limits off', () => {
  const { sessions_timebox: timebox, sessions_inactivity_timeout: idle } = JSON.parse(readFileSync('supabase/auth.json', 'utf8'));
  assert.deepEqual([timebox, idle], [0, 0]);
});

test('SESS-01: a limit set in the dashboard shows as a difference and fails the health check', () => {
  for (const key of ['sessions_timebox', 'sessions_inactivity_timeout']) {
    const settings = { sessions_timebox: 0, sessions_inactivity_timeout: 0, [key]: 24 };
    assert.match(against('check', settings).stdout, new RegExp(`differs ${key}: 24 -> 0\\n`));
    const health = against('health', settings);
    assert.match(health.stdout, /FAIL members stay signed in/);
    assert.notEqual(health.status, 0);
  }
});

test('SESS-01: off is off, whether Supabase says 0 or null', () => {
  for (const off of [0, null]) {
    const settings = { sessions_timebox: off, sessions_inactivity_timeout: off };
    assert.match(against('check', settings).stdout, /same {4}sessions_timebox\n {2}same {4}sessions_inactivity_timeout\n/);
    assert.match(against('health', settings).stdout, /ok {3}members stay signed in/);
  }
});

test('it says which service sends the codes and whether the robot check is on, and never prints the host, user or password', () => {
  const says = (settings) => against('check', { smtp_user: 'a-user', smtp_pass: 'a-pass', ...settings }).stdout;
  assert.match(says({ smtp_host: 'smtp-relay.brevo.com', security_captcha_enabled: false }), /emails go through Brevo\n.*robot check on sign-in is off\n/);
  assert.match(says({ smtp_host: 'smtp.resend.com', security_captcha_enabled: true }), /emails go through Resend\n.*robot check on sign-in is on\n/);
  assert.match(says({}), /emails go through Supabase itself\n.*robot check on sign-in is not known\n/);
  const other = says({ smtp_host: 'mail.elsewhere.test' });
  assert.match(other, /emails go through another service\n/);
  assert.doesNotMatch(other, /elsewhere|a-user|a-pass/);
});

test('ONE-NIGHT: 150 codes an address changes those two limits only, and the next ordinary run puts back 30', () => {
  const run = (perAddress, settings) => spawnSync(process.execPath, [
    '--import', `data:text/javascript,globalThis.fetch=async()=>new Response(${encodeURIComponent(JSON.stringify(JSON.stringify(settings)))})`,
    'scripts/auth-config.mjs', 'check',
  ], { encoding: 'utf8', env: { PROJECT_REF: 'fixture', SUPABASE_ACCESS_TOKEN: 'fixture', CODES_PER_ADDRESS: perAddress } });
  const now = { rate_limit_otp: 30, rate_limit_verify: 30, smtp_max_frequency: 60, rate_limit_email_sent: 250 };
  const up = run('150', now).stdout;
  assert.match(up, /differs rate_limit_otp: 30 -> 150\n/);
  assert.match(up, /differs rate_limit_verify: 30 -> 150\n/);
  assert.match(up, /same {4}rate_limit_email_sent\n {2}same {4}smtp_max_frequency\n/);
  for (const ordinary of ['', '30']) {
    const back = run(ordinary, { ...now, rate_limit_otp: 150, rate_limit_verify: 150 }).stdout;
    assert.match(back, /differs rate_limit_otp: 150 -> 30\n/);
    assert.match(back, /differs rate_limit_verify: 150 -> 30\n/);
  }
  assert.notEqual(run('1000', now).status, 0);
});
