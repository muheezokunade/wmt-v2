// F-16: the two engineering checks, on throwaway folders.  node --test scripts/engineering/engineering-checks.node-check.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

const here = resolve('scripts/engineering');
const run = (script, cwd, args = []) => spawnSync(process.execPath, [join(here, script), ...args], { cwd, encoding: 'utf8' });
const tree = (files) => {
  const dir = mkdtempSync(join(tmpdir(), 'f16-'));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(dir, path, '..'), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
};

test('import-cycles: a new cycle fails, naming its files', () => {
  const dir = tree({ 'src/a.ts': "import { b } from './b';\nexport const a = 1;\n", 'src/b.ts': "import { a } from './a';\nexport const b = 2;\n" });
  const r = run('import-cycles.mjs', dir, ['src']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /src\/a\.ts <-> src\/b\.ts/);
});

test('import-cycles: type-only imports and one-way imports pass', () => {
  const dir = tree({
    'src/a.ts': "import type { B } from './b';\nexport const a: B | 1 = 1;\n",
    'src/b.ts': "import { a } from './a';\nexport type B = typeof a;\n",
    'src/c/index.ts': "export { a } from '../a';\n",
  });
  const r = run('import-cycles.mjs', dir, ['src']);
  assert.equal(r.status, 0, r.stderr);
});

test('architecture-check: a missing doc, section, Worker, workflow or app area fails', () => {
  const sections = ['System', 'Database', 'Data flows', 'Service dependencies', 'Authentication and authorisation', 'Payments',
    'Background jobs', 'Deployment', 'Security boundaries', 'Decisions and trade-offs', 'Known debt'];
  const full = `${sections.map((s) => `## ${s}\n`).join('\n')}\nworkers/notify src/routes/today \`ci.yml\`\n`;
  const base = { 'workers/notify/src/index.ts': '', 'src/routes/today/Today.tsx': '', '.github/workflows/ci.yml': '' };
  assert.equal(run('architecture-check.mjs', tree(base), ['.']).status, 1, 'no doc');
  assert.equal(run('architecture-check.mjs', tree({ ...base, 'docs/engineering/architecture.md': full }), ['.']).status, 0, 'complete');
  const noFlow = tree({ ...base, '.github/workflows/new.yml': '', 'docs/engineering/architecture.md': full });
  const r = run('architecture-check.mjs', noFlow, ['.']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /workflow new\.yml is not named/);
  const noSection = tree({ ...base, 'docs/engineering/architecture.md': full.replace('## Known debt\n', '') });
  assert.match(run('architecture-check.mjs', noSection, ['.']).stderr, /"## Known debt" is missing/);
});
