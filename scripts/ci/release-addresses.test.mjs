// RELEASE-ADDRESSES: deploy.yml asks Cloudflare for the workers.dev subdomain, and every Worker's address in the build comes from
// it. When Cloudflare doesn't answer, a live release must stop: without the addresses it would go out with no payments, Qur'an
// reader or uploads, and the smoke can't tell. This runs the step's own script, as written, with a pretend curl and no waiting.
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';

/** The step's `run: |` block, unindented. */
function stepScript() {
  const lines = readFileSync('.github/workflows/deploy.yml', 'utf8').split('\n');
  const step = lines.findIndex((l) => /- name: Files Worker address for this build/.test(l));
  expect(step).toBeGreaterThan(-1);
  const run = lines.findIndex((l, i) => i > step && /^\s+run: \|\s*$/.test(l));
  const indent = lines[run].search(/\S/);
  const body = [];
  for (const l of lines.slice(run + 1)) {
    if (l.trim() !== '' && l.search(/\S/) <= indent) break;
    body.push(l);
  }
  const strip = Math.min(...body.filter((l) => l.trim()).map((l) => l.search(/\S/)));
  return body.map((l) => l.slice(strip)).join('\n');
}

/** Cloudflare answers from the `answersAt`th time it's asked. */
function build(target, answersAt) {
  const dir = mkdtempSync(join(tmpdir(), 'addresses-'));
  try {
    const at = (name) => join(dir, name);
    const tool = (name, body) => { writeFileSync(at(name), `#!/bin/bash\n${body}\n`); chmodSync(at(name), 0o755); };
    tool('curl', `echo x >> "${at('asked')}"; if [ "$(wc -l < "${at('asked')}")" -ge ${answersAt} ]; then echo '{"result":{"subdomain":"example"}}'; else echo '{"success":false}'; exit 22; fi`);
    tool('sleep', 'exit 0');
    writeFileSync(at('env'), '');
    writeFileSync(at('step.sh'), stepScript());
    const run = spawnSync('bash', ['-e', at('step.sh')], { encoding: 'utf8', env: {
      PATH: `${dir}:${process.env.PATH}`, GITHUB_ENV: at('env'), TARGET: target, CLOUDFLARE_API_TOKEN: 'none', CLOUDFLARE_ACCOUNT_ID: 'none',
      LIVE_WORKERS: 'quran,registration,notify,payments,coach', REGISTRATION_URL: '', STAGING_DISABLED_CAPABILITIES: '',
    } });
    const names = readFileSync(at('env'), 'utf8').split('\n').filter((l) => l.includes('https://')).map((l) => l.split('=')[0]);
    return { code: run.status, asked: readFileSync(at('asked'), 'utf8').trim().split('\n').length, names, said: run.stdout };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const LIVE = ['VITE_COACH_URL', 'VITE_FILES_URL', 'VITE_NOTIFY_URL', 'VITE_PAYMENTS_URL', 'VITE_QURAN_READER_URL', 'VITE_WEBSITE_REGISTRATION_URL'];

it('a live release has every live Worker’s address', () => {
  const { code, asked, names } = build('production', 1);
  expect([code, asked, [...names].sort()]).toEqual([0, 1, LIVE]);
});

it('Cloudflare answers the third time: nothing is missing', () => {
  const { code, asked, names } = build('production', 3);
  expect([code, asked, [...names].sort()]).toEqual([0, 3, LIVE]);
});

it('Cloudflare never answers: a live release stops, and says so', () => {
  const { code, asked, names, said } = build('production', 99);
  expect([code, asked, names]).toEqual([1, 5, []]);
  expect(said).toMatch(/::error::.*Nothing was released/);
});

it('Cloudflare never answers: a preview is still built, with a warning', () => {
  const { code, names, said } = build('staging', 99);
  expect([code, names]).toEqual([0, []]);
  expect(said).toMatch(/::warning::/);
});
