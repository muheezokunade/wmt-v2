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
  assert.match(compare('').stdout, /rate_limit_email_sent: undefined -> 100\n/);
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
