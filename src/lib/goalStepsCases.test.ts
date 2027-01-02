import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/** GOAL-STEPS: the app and the database work out an action's days by the same table. */
describe('the table of dates', () => {
  it('is the same, line for line, in the database test', () => {
    const table = readFileSync('src/lib/goalSteps.cases.json', 'utf8');
    const database = readFileSync('supabase/tests/database/goal_steps.test.sql', 'utf8').split('$cases$')[1];
    expect(JSON.parse(table)).toHaveLength(23);
    expect(database?.trim()).toBe(table.trim());
  });
});
