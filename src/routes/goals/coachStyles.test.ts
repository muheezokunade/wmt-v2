// @vitest-environment node
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

// The quiet line once took the name of the plan's "Throw it away", which then moved to the left.
it('COACH: no style is given the name of another', () => {
  const css = readFileSync('src/routes/goals/Coach.module.css', 'utf8');
  const names = [...css.matchAll(/^\.([\w-]+) \{/gm)].map((m) => m[1]!);
  expect(names.length).toBeGreaterThan(50);
  expect(names.filter((name, i) => names.indexOf(name) !== i)).toEqual([]);
});
