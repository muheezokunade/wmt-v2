// SHOW-REWARDS: deploy.yml's "Which build this is" step turns the medal case on in previews, and in production only
// when the repository variable MEDALS_ON is true. This runs that step's own script, as written, for each case.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** The step's `run: |` block, unindented. */
function stepScript() {
  const lines = readFileSync('.github/workflows/deploy.yml', 'utf8').split('\n');
  const step = lines.findIndex((l) => /- name: Which build this is\s*$/.test(l));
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

function build(env) {
  const dir = mkdtempSync(join(tmpdir(), 'medals-'));
  try {
    const script = join(dir, 'step.sh');
    const out = join(dir, 'env');
    writeFileSync(script, stepScript());
    writeFileSync(out, '');
    execFileSync('bash', ['-e', script], { env: { PATH: process.env.PATH, GITHUB_ENV: out, ...env }, stdio: 'pipe' });
    return Object.fromEntries(readFileSync(out, 'utf8').trim().split('\n').map((l) => l.split('=')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('SHOW-REWARDS: MEDALS_ON → VITE_MEDALS', () => {
  it('the step reads the repository variable', () => {
    expect(readFileSync('.github/workflows/deploy.yml', 'utf8')).toContain('MEDALS_ON: ${{ vars.MEDALS_ON }}');
  });
  it('production: off until MEDALS_ON is true', () => {
    expect(build({ TARGET: 'production' }).VITE_MEDALS).toBe('false');
    expect(build({ TARGET: 'production', MEDALS_ON: 'false' }).VITE_MEDALS).toBe('false');
    expect(build({ TARGET: 'production', MEDALS_ON: 'yes' }).VITE_MEDALS).toBe('false');
    expect(build({ TARGET: 'production', MEDALS_ON: 'true' }).VITE_MEDALS).toBe('true');
  });
  it('previews: always on', () => {
    expect(build({ TARGET: 'staging' }).VITE_MEDALS).toBe('true');
    expect(build({ TARGET: 'staging', MEDALS_ON: 'false' }).VITE_MEDALS).toBe('true');
  });
  it('leaves motion as it was', () => {
    expect(build({ TARGET: 'production' }).VITE_MOTION).toBe('false');
    expect(build({ TARGET: 'production', MOTION_ON: 'true', MEDALS_ON: 'true' }).VITE_MOTION).toBe('true');
  });
});
