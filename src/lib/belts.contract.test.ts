// @vitest-environment node
// F-16 (#269), known debt 2: the belt lines live in the app (beltDefinitions.ts, for the screen) and in the
// database (private.belt_lines(), which promotes). They must say the same thing; this fails when they don't.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BELTS } from './beltDefinitions';

/** The newest migration that (re)defines private.belt_lines(), and the (belt, xp) pairs in it. */
function databaseLines(): Array<{ name: string; xp: number }> {
  const dir = join(process.cwd(), 'supabase/migrations');
  const file = readdirSync(dir).sort().reverse()
    .find((name) => /function private\.belt_lines\(\)/.test(readFileSync(join(dir, name), 'utf8')));
  if (!file) throw new Error('No migration defines private.belt_lines()');
  const sql = readFileSync(join(dir, file), 'utf8');
  const body = sql.slice(sql.search(/function private\.belt_lines\(\)/));
  const values = body.slice(0, body.indexOf('$$;', body.indexOf('$$') + 2));
  return [...values.matchAll(/\('([a-z]+)',\s*\d+::smallint,\s*(\d+)\)/g)].map((m) => ({ name: m[1]!, xp: Number(m[2]) }));
}

describe('belt lines: app and database agree (DEC-13)', () => {
  it('has the same belts, in the same order, at the same XP', () => {
    const db = databaseLines();
    expect(db.length).toBe(6);
    expect(BELTS.map((b) => ({ name: b.name.toLowerCase(), xp: b.xp }))).toEqual(db);
  });
});
