// F-13 (#266): what a built app expects of the database, read from its source.
//
// A Pages rollback puts the previous app back in front of the current database, so every PR's
// migrations must still serve the app that is live now (expand before deploy, contract later).
// This module reads an app's source (main's, in CI) and lists what it calls through PostgREST:
//   - every .rpc('name', { args }) with the argument names it passes
//   - every .from('table') with the columns it selects, filters on, inserts or updates
// check.mjs then holds that list against a database's catalog.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';

const FILTERS = new Set(['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'like', 'ilike', 'is', 'in', 'contains', 'containedBy', 'order', 'not', 'match']);
const WRITES = { insert: ['insert'], update: ['update'], upsert: ['insert', 'update'] };
const SKIP = /(\.test\.[tj]sx?|\.spec\.[tj]sx?|\.d\.ts)$/;

/** Source files under a directory, tests left out. */
export function sourceFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '__tests__' || name.startsWith('.')) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...sourceFiles(path));
    else if (/\.(ts|tsx|js|jsx|mjs)$/.test(name) && !SKIP.test(name)) out.push(path);
  }
  return out.sort();
}

const text = (node) => (node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) ? node.text : null);

/** The plain text an argument can be: one, or both sides of `switch ? 'a, b' : 'a'`. */
const texts = (node) => (node && ts.isConditionalExpression(node) ? [...texts(node.whenTrue), ...texts(node.whenFalse)] : [text(node)].filter(Boolean));

/** Property names of an object literal; `open` is true when a spread or computed name hides some. */
function keys(node) {
  if (!node || !ts.isObjectLiteralExpression(node)) return { names: [], open: true };
  const names = [];
  let open = false;
  for (const p of node.properties) {
    if ((ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p) || ts.isMethodDeclaration(p)) && p.name) {
      const n = ts.isIdentifier(p.name) || ts.isStringLiteral(p.name) ? p.name.text : null;
      if (n) names.push(n); else open = true;
    } else open = true;
  }
  return { names, open };
}

/** Plain column names in a PostgREST select list; embedded resources and `*` are left out. */
export function selectColumns(list) {
  const out = [];
  let depth = 0, item = '';
  for (const ch of `${list},`) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      let s = item.trim();
      item = '';
      if (!s || s === '*' || s.includes('(')) continue;
      s = s.replace(/::.*$/, '').replace(/^[A-Za-z_][A-Za-z0-9_]*:/, '').replace(/->>?.*$/, '').trim();
      if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(s) && s !== 'count') out.push(s);
      continue;
    }
    item += ch;
  }
  return out;
}

function isStorage(expr) {
  // supabase().storage.from('bucket') and Array.from('x') are not tables.
  const t = expr.getText();
  return /(^|\.)storage$/.test(t) || /(^|\.)storage\(\)$/.test(t) || t === 'Array';
}

/** The app's database contract: { rpcs: [...], tables: [...] }, each entry with where it's used. */
export function readContract(root) {
  const rpcs = [];
  const tables = [];
  for (const file of sourceFiles(root)) {
    const src = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true,
      file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const where = (node) => `${relative(process.cwd(), file)}:${src.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
    const visit = (node) => {
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
        const method = node.expression.name.text;
        const first = text(node.arguments[0]);
        if (method === 'rpc' && first) {
          const { names, open } = node.arguments[1] ? keys(node.arguments[1]) : { names: [], open: false };
          rpcs.push({ name: first, args: names, open, where: where(node) });
        } else if (method === 'from' && first && !isStorage(node.expression.expression)) {
          const use = { name: first, columns: { select: [], insert: [], update: [] }, where: where(node) };
          // Walk up the builder chain: .from('t').select('a, b').eq('c', x) ...
          let call = node;
          while (ts.isPropertyAccessExpression(call.parent) && ts.isCallExpression(call.parent.parent)) {
            const m = call.parent.name.text;
            const next = call.parent.parent;
            const arg = next.arguments[0];
            if (m === 'select') use.columns.select.push(...texts(arg).flatMap(selectColumns));
            else if (FILTERS.has(m) && text(arg) && /^[A-Za-z_][A-Za-z0-9_]*$/.test(text(arg))) use.columns.select.push(text(arg));
            else if (WRITES[m]) {
              const rows = arg && ts.isArrayLiteralExpression(arg) ? arg.elements : [arg];
              for (const row of rows) for (const k of keys(row).names) for (const kind of WRITES[m]) use.columns[kind].push(k);
            }
            call = next;
          }
          for (const k of Object.keys(use.columns)) use.columns[k] = [...new Set(use.columns[k])].sort();
          tables.push(use);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(src);
  }
  return { rpcs, tables };
}
