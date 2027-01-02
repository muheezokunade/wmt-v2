import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/** Every kind of file the migrations allow has a line in kinds.py, so how long it's kept is decided before it's live. */
const dir = 'supabase/migrations/';
const KIND_CHECK = /add constraint files_kind_check\s+check \(kind in \(([^)]+)\)\)/g;

describe('File retention: every kind', () => {
  const lists = readdirSync(dir).filter((name) => name.endsWith('.sql')).sort()
    .flatMap((name) => [...readFileSync(dir + name, 'utf8').matchAll(KIND_CHECK)].map((m) => m[1]));
  const allowed = [...(lists.at(-1) ?? '').matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
  const decided = [...readFileSync('scripts/retention/kinds.py', 'utf8').matchAll(/^ {4}'([a-z_]+)':\s+Kind\(/gm)].map((m) => m[1]);

  it('finds the list in the migrations', () => expect(allowed).toContain('reflection_note'));
  it('has a line for each kind the database allows: add yours to scripts/retention/kinds.py', () => {
    expect(allowed.filter((kind) => !decided.includes(kind))).toEqual([]);
  });
});
