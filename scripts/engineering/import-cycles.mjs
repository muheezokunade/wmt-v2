// F-16 (#269): fails when the app or the Workers import themselves in a circle. Plain Node, no dependency.
// Follows relative value imports and re-exports ("./x", "../y") between .ts/.tsx files; `import type`
// is left out because it disappears at build time and can't cause a runtime cycle.
//   node scripts/engineering/import-cycles.mjs [dir ...]      (default: src workers)
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

const roots = process.argv.slice(2).length ? process.argv.slice(2) : ['src', 'workers'];
const files = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else if (/\.(ts|tsx)$/.test(name) && !/\.d\.ts$/.test(name)) files.push(resolve(path));
  }
};
for (const root of roots) if (existsSync(root)) walk(root);

const IMPORT = /(?:^|\n)\s*(?:import|export)\s+(type\s+)?(?:[^'";]*?\s+from\s+)?['"](\.{1,2}\/[^'"]+)['"]/g;
const target = (from, spec) => {
  const base = resolve(dirname(from), spec);
  for (const p of [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')]) {
    if (existsSync(p) && statSync(p).isFile() && /\.(ts|tsx)$/.test(p)) return p;
  }
  return null;
};

const graph = new Map();
for (const file of files) {
  const text = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const edges = new Set();
  for (const m of text.matchAll(IMPORT)) {
    if (m[1]) continue; // import type / export type
    const to = target(file, m[2]);
    if (to && to !== file) edges.add(to);
  }
  graph.set(file, [...edges]);
}

// Tarjan's strongly connected components: any component with more than one file is a cycle.
let index = 0;
const stack = [];
const on = new Set();
const idx = new Map();
const low = new Map();
const cycles = [];
const visit = (v) => {
  idx.set(v, index); low.set(v, index); index += 1; stack.push(v); on.add(v);
  for (const w of graph.get(v) ?? []) {
    if (!graph.has(w)) continue;
    if (!idx.has(w)) { visit(w); low.set(v, Math.min(low.get(v), low.get(w))); }
    else if (on.has(w)) low.set(v, Math.min(low.get(v), idx.get(w)));
  }
  if (low.get(v) === idx.get(v)) {
    const scc = [];
    let w;
    do { w = stack.pop(); on.delete(w); scc.push(w); } while (w !== v);
    if (scc.length > 1) cycles.push(scc.map((f) => relative(process.cwd(), f)).sort());
  }
};
for (const v of graph.keys()) if (!idx.has(v)) visit(v);

// Known cycles, each with the issue that removes it. Nothing new may join this list without a reason.
const KNOWN = new Map([
  ['workers/payments/src/adminRefund.ts <-> workers/payments/src/checkout.ts <-> workers/payments/src/handler.ts',
   'F-16 known debt: move rpc/serviceHeaders/verify out of handler.ts (payments owner)'],
]);
const found = cycles.map((c) => c.join(' <-> '));
const fresh = found.filter((c) => !KNOWN.has(c));
for (const c of found.filter((c) => KNOWN.has(c))) console.warn(`Known import cycle (${KNOWN.get(c)}): ${c}`);
for (const k of KNOWN.keys()) if (!found.includes(k) && roots.some((r) => k.startsWith(`${r}/`))) console.warn(`Known cycle no longer found, remove it from KNOWN: ${k}`);
if (fresh.length) {
  console.error(`New import cycles: ${fresh.length}`);
  for (const c of fresh) console.error(`  - ${c}`);
  process.exit(1);
}
console.log(`No new import cycles in ${roots.join(', ')} (${files.length} files).`);
