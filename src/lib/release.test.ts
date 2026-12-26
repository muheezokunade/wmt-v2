// ONE-RELEASE: the release is read from index.html, and the JavaScript never names it.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { appRelease } from './release';
import { appVersion } from './problems';

afterEach(() => document.head.querySelectorAll('meta[name="wmt-release"]').forEach((m) => m.remove()));

describe('ONE-RELEASE', () => {
  it('reads the commit from index.html, and a problem report gives it shortened', () => {
    expect(appRelease()).toBeUndefined();
    expect(appVersion()).toBe('local');
    const meta = document.createElement('meta');
    meta.name = 'wmt-release';
    meta.content = '043c911e7b31845e2daf8b512a0f913e7e17d902';
    document.head.append(meta);
    expect(appRelease()).toBe('043c911e7b31845e2daf8b512a0f913e7e17d902');
    expect(appVersion()).toBe('043c911e7b31');
  });

  it('no file in src reads VITE_RELEASE (it would be baked in, and rename the files every commit)', () => {
    const files: string[] = [];
    const walk = (dir: string) => readdirSync(dir).forEach((name) => {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.(ts|tsx)$/.test(name) && !name.endsWith('.test.ts')) files.push(path);
    });
    walk('src');
    expect(files.filter((f) => readFileSync(f, 'utf8').includes('VITE_RELEASE'))).toEqual([]);
  });
});
