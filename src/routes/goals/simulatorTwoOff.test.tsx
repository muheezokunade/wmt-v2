// GOAL-SIM 2 is off unless both switches are on: no link, no route and nothing read.
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.resetModules(); });

describe.each([['both off', '', ''], ['only the first on', 'true', ''], ['only the second on', '', 'true']])('%s', (_what, one, two) => {
  async function load() {
    vi.resetModules();
    vi.stubEnv('VITE_GOAL_SIMULATOR', one);
    vi.stubEnv('VITE_GOAL_SIMULATOR_2', two);
    const { goalSimulator2Enabled } = await import('../../lib/simulator/flag');
    expect(goalSimulator2Enabled).toBe(false);
    const goals = await import('../../lib/goals');
    const app = await import('../../test/renderApp');
    const { sampleFutureGoals } = await import('../dev/goalSimSamples');
    const visit = (path: string) => {
      const view = app.renderApp(path);
      const month = goals.monthStart(new Date());
      view.queryClient.setQueryData(goals.goalsKey(app.TEST_SPACE.id, app.TEST_USER.id, month), sampleFutureGoals(month));
      view.queryClient.setQueryData(goals.goalProgressKey(app.TEST_SPACE.id, app.TEST_USER.id, month), new Map());
      return view;
    };
    return { visit };
  }
  const reads = (view: { queryClient: { getQueryCache: () => { getAll: () => Array<{ queryKey: readonly unknown[]; state: { fetchStatus: string; dataUpdateCount: number; errorUpdateCount: number } }> } } }) =>
    view.queryClient.getQueryCache().getAll().filter((q) => q.queryKey[0] === 'goal-sim-lines' && (q.state.fetchStatus !== 'idle' || q.state.dataUpdateCount + q.state.errorUpdateCount > 0));

  it('Goals has no link', async () => {
    const { visit } = await load();
    const view = visit('/goals');
    expect(await screen.findByText('Read more books')).toBeTruthy();
    expect(screen.queryByText('Your Future Self')).toBeNull();
    expect(reads(view)).toEqual([]);
  });

  it('the routes aren’t there', async () => {
    const { visit } = await load();
    for (const path of ['/goals/future', '/goals/simulate/target']) {
      const view = visit(path);
      await new Promise((r) => setTimeout(r, 50));
      expect(screen.queryByText('Meet yourself on')).toBeNull();
      expect(screen.queryByText('Where you want to be')).toBeNull();
      expect(reads(view)).toEqual([]);
      view.unmount();
    }
  });

  if (one) it('the simulator is part 1’s, and reads no more than it did', async () => {
    const { visit } = await load();
    const view = visit('/goals/simulate?goal=f3');
    expect(await screen.findByText('80% is WMT’s mark. Moving this changes nothing in your goals.')).toBeTruthy();
    expect(screen.queryByText('Side by side')).toBeNull();
    expect(screen.queryByText('My own pace')).toBeNull();
    expect(reads(view)).toEqual([]);
  });
});
