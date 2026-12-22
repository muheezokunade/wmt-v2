// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { BUDGET, OPENINGS, keyIn, measure, reach } from './check-bundle-size.mjs';

const MANIFEST = {
  'index.html': { file: 'assets/index.js', isEntry: true, dynamicImports: ['_Landing-a.js', '_App-a.js'] },
  '_Landing-a.js': { file: 'assets/Landing.js', name: 'Landing', imports: ['index.html'] },
  '_App-a.js': { file: 'assets/App.js', name: 'App', imports: ['index.html', '_shared.js'], dynamicImports: ['src/app/AppGate.tsx', 'src/routes/tabs/Today.tsx', 'src/routes/auth/SignIn.tsx'] },
  '_App-b.css': { file: 'assets/App.css', src: '_App-b.css' },
  '_shared.js': { file: 'assets/shared.js', imports: ['_App-a.js'] },
  'src/app/AppGate.tsx': { file: 'assets/AppGate.js', imports: ['_App-a.js', '_shared.js'] },
  'src/routes/tabs/Today.tsx': { file: 'assets/Today.js', imports: ['_App-a.js', '_deep.js'] },
  '_deep.js': { file: 'assets/deep.js' },
  'src/routes/auth/SignIn.tsx': { file: 'assets/SignIn.js', imports: ['_App-a.js'] },
};
const opening = (name) => measure(MANIFEST, () => 1, OPENINGS, keyIn(MANIFEST)).rows.find((row) => row.name.startsWith(name));

describe('BUNDLE-GRAPH: what opening the app downloads', () => {
  it('follows every import, through loops, and lazy ones only when asked', () => {
    expect([...reach(MANIFEST, ['index.html'])]).toEqual(['assets/index.js']);
    expect(reach(MANIFEST, ['index.html'], true).size).toBe(8);
  });

  it('counts each file once, with what a screen imports two steps away', () => {
    expect([...opening('Today').files].sort()).toEqual(['App', 'AppGate', 'Today', 'deep', 'index', 'shared'].map((n) => `assets/${n}.js`));
    expect([...opening('Website').files].sort()).toEqual(['assets/Landing.js', 'assets/index.js']);
  });

  it('is over only past the limit', () => {
    const at = (bytes) => measure(MANIFEST, (file) => (file === 'assets/index.js' ? bytes : 0), [{ name: 'x', screens: [], limit: BUDGET }]).rows[0].over;
    expect(at(BUDGET)).toBe(false);
    expect(at(BUDGET + 1)).toBe(true);
  });

  it('stops when a screen was renamed, instead of measuring less', () => {
    const { 'src/routes/tabs/Today.tsx': _gone, ...rest } = MANIFEST;
    expect(() => measure(rest, () => 1, OPENINGS, keyIn(rest))).toThrow('is not in the build');
  });
});

describe('BUNDLE-GRAPH: the check on a build', () => {
  let dist;
  beforeEach(() => { dist = mkdtempSync(join(tmpdir(), 'bundle-')); });
  afterEach(() => rmSync(dist, { recursive: true, force: true }));

  /** A build whose page names one tiny file; `heavy` KB of it (not compressible) sit in a file Today imports. */
  function run(heavy, signIn = 'GoTrueClient') {
    mkdirSync(join(dist, 'dist/.vite'), { recursive: true });
    mkdirSync(join(dist, 'dist/assets'));
    writeFileSync(join(dist, 'dist/index.html'), '<script type="module" crossorigin src="/assets/index.js"></script>');
    writeFileSync(join(dist, 'dist/.vite/manifest.json'), JSON.stringify(MANIFEST));
    for (const { file } of Object.values(MANIFEST)) writeFileSync(join(dist, 'dist', file), `// ${file}`);
    writeFileSync(join(dist, 'dist/assets/App.js'), `// ${signIn}`);
    writeFileSync(join(dist, 'dist/assets/deep.js'), randomBytes(heavy * 1024));
    return spawnSync('node', [resolve('scripts/check-bundle-size.mjs')], { cwd: dist, encoding: 'utf8' });
  }

  it('fails when the weight is behind a lazy screen, and names the file', () => {
    const { status, stderr } = run(300);
    expect(status).toBe(1);
    expect(stderr).toContain('assets/deep.js');
  });

  it('passes a light one', () => expect(run(20).status).toBe(0));

  it('refuses a build made without the sign-in code', () => {
    const { status, stderr } = run(20, 'nothing');
    expect(status).not.toBe(0);
    expect(stderr).toContain('VITE_SUPABASE_URL');
  });
});
