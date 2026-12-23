import { expect, it } from 'vitest';
import { GOAL_TEMPLATES } from './goals';
import { STARTER_PLAN } from './starterPlan';

// TEN-DAYS (#27, 23 Dec): "Read 2 pages" counted 1, so thirty perfect days were 30 of 60 pages and "Missed".
const DAYS = { daily: 30, weekdays: 20, days: 0 } as Record<string, number>;
const oneAction = [...STARTER_PLAN.map((a) => a.goal), ...GOAL_TEMPLATES].filter((g) => g.actions.length === 1);

it.each(oneAction.map((g) => [g.title, g] as const))('%s: doing it every time reaches its target', (_, goal) => {
  const action = goal.actions[0]!;
  expect((action.amount ?? 1) * DAYS[action.schedule]!).toBeGreaterThanOrEqual(goal.target_value);
});
