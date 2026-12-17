// F-16 (#269): docs/engineering/architecture.md must exist, have every section the acceptance criteria
// ask for, and name every Worker, workflow and app area, so it can't silently fall behind the code.
//   node scripts/engineering/architecture-check.mjs [repo root]
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = process.argv[2] ?? '.';
export const SECTIONS = [
  'System', 'Database', 'Data flows', 'Service dependencies', 'Authentication and authorisation', 'Payments',
  'Background jobs', 'Deployment', 'Security boundaries', 'Decisions and trade-offs', 'Known debt',
];

const problems = [];
const docPath = join(root, 'docs/engineering/architecture.md');
if (!existsSync(docPath)) {
  problems.push('docs/engineering/architecture.md is missing');
} else {
  const doc = readFileSync(docPath, 'utf8');
  for (const section of SECTIONS) {
    if (!new RegExp(`^## ${section.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'm').test(doc)) problems.push(`section "## ${section}" is missing`);
  }
  const dirs = (path) => (existsSync(join(root, path)) ? readdirSync(join(root, path)).filter((n) => statSync(join(root, path, n)).isDirectory()) : []);
  for (const w of dirs('workers')) if (!doc.includes(`workers/${w}`)) problems.push(`Worker workers/${w} is not named`);
  for (const r of dirs('src/routes')) if (!doc.includes(`src/routes/${r}`)) problems.push(`app area src/routes/${r} is not named`);
  const flows = existsSync(join(root, '.github/workflows')) ? readdirSync(join(root, '.github/workflows')).filter((n) => /\.ya?ml$/.test(n)) : [];
  for (const f of flows) if (!doc.includes(`\`${f}\``)) problems.push(`workflow ${f} is not named`);
}

if (problems.length) {
  console.error(`docs/engineering/architecture.md is out of step with the code (${problems.length}):`);
  for (const p of problems) console.error(`  - ${p}`);
  console.error('Add the missing names or sections (a line each is enough).');
  process.exit(1);
}
console.log('docs/engineering/architecture.md names every Worker, workflow and app area, with every section.');
