import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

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
