// JOIN-BLANK (#830 28 Dec): straight after joining, the gate sends her to Welcome while NoSpace's own navigate('/today')
// lands. That navigation used to cancel the gate's, leaving its <Navigate> mounted and spent: a blank page until a reload.
import { act, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { onboardingKey } from '../lib/onboarding';
import { TEST_SPACE, TEST_USER, renderApp } from '../test/renderApp';

// Welcome's file takes a moment to come, as on a phone.
vi.mock('../routes/welcome/Welcome', async () => {
  await new Promise((resolve) => setTimeout(resolve, 400));
  return { Component: () => <h1>Welcome step</h1> };
});

afterEach(() => { window.localStorage.clear(); window.sessionStorage.clear(); });

it('JOIN-BLANK: a navigation that lands while the gate is sending her to Welcome still ends on Welcome', async () => {
  const unfinished = { step: 1, completed_at: null, focus: null, blockers: null, from_old_app: false };
  const view = renderApp('/goals');
  view.queryClient.setQueryData(onboardingKey(TEST_SPACE.id, TEST_USER.id), unfinished);
  // The gate has asked for /welcome/1 and its files are still loading when NoSpace's own navigation lands.
  await waitFor(() => expect(view.router.state.navigation.location?.pathname).toBe('/welcome/1'));
  await act(async () => { await view.router.navigate('/today', { replace: true }); });
  expect(view.router.state.location.pathname).toBe('/today');
  await waitFor(() => expect(view.router.state.location.pathname).toBe('/welcome/1'), { timeout: 5000 });
});
