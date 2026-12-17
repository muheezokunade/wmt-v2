// @vitest-environment node
// F-16 (#269), known debt 3: score() (the instant ring and "On track") must give the same verdict as the
// day engine for every case in the shared table, which lives in
// supabase/tests/database/f16_day_score_contract.test.sql. That file runs the real engine on the same
// cases, so changing the rule in one place only turns one of the two red.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { score } from './today';

type Case = { case: string; rule: boolean; done: number; must_done: boolean; expect: 'perfect' | 'met' | 'missed' };

function cases(): Case[] {
  const sql = readFileSync(join(process.cwd(), 'supabase/tests/database/f16_day_score_contract.test.sql'), 'utf8');
  const m = sql.match(/\$cases\$([\s\S]*?)\$cases\$/);
  if (!m) throw new Error('No $cases$ table in the day-score contract file');
  return JSON.parse(m[1]!) as Case[];
}

describe('day score: the app agrees with the engine (shared cases)', () => {
  const table = cases();
  it('has cases', () => expect(table.length).toBeGreaterThanOrEqual(5));
  for (const c of table) {
    it(c.case, () => {
      const mustLeft = c.must_done ? 0 : 1;
      const sc = score(c.done, 5, 80, mustLeft, c.rule);
      expect(sc.perfect && !sc.mustOpen ? 'perfect' : sc.met ? 'met' : 'missed').toBe(c.expect);
    });
  }
});
