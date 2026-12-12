import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// UI audit 6 Dec, finding 8: decision and task codes (DEC-21, PAY-04, DS-3) are for the builders and
// the tracker, never for members or admins. Comments may cite them; what the screens say may not.
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'dev' ? [] : files(path);
    return /\.tsx$/.test(name) && !/\.test\.tsx$/.test(name) ? [path] : [];
  });
}

function withoutComments(source: string): string {
  return source
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '') // {/* JSX comments */}
    .replace(/\/\*[\s\S]*?\*\//g, '') // /* block comments */
    .replace(/(^|[^:'"`])\/\/.*$/gm, '$1'); // // line comments (not URLs)
}

describe('UI copy', () => {
  it('never shows an internal decision or task code', () => {
    const found = files('src/routes')
      .concat(files('src/components'), files('src/app'))
      .flatMap((path) =>
        [...withoutComments(readFileSync(path, 'utf8')).matchAll(/\b(?:DEC|PAY|DS)-\d+\b/g)].map((m) => `${path}: ${m[0]}`),
      );
    expect(found).toEqual([]);
  });
});
