import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, Link, Outlet, RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SpaceContext } from '../app/space';
import { AuthContext } from '../lib/auth';
import { CoachApiContext, CoachError, coachKey, type CoachAnswer, type CoachState } from '../lib/coach';
import { COACH_VERSION } from '../lib/coachWords';
import { goalsKey, monthStart, nextMonthStart } from '../lib/goals';
import { profileKey } from '../lib/you';
import { Component as OldAddress } from '../routes/goals/CoachOpen';
import '../routes/goals/CoachPanel';
import { CoachDock } from './CoachDock';
import { CoachOffer } from './CoachOffer';

// COACH-BUTTON: the coach's button on every page, and the sheet or window it opens.
const USER = { id: 'u1', email: 'member@example.test' };
const SPACE = { id: 's1', slug: 'wmt', name: 'WMT', role: 'member' as const };
const open: CoachState = { open: true, agreed: COACH_VERSION, full: false, session: null };
const shut: CoachState = { ...open, open: false, agreed: null };
const ask = vi.fn<() => Promise<CoachAnswer>>();
const api = { state: vi.fn<() => Promise<CoachState>>(), agree: vi.fn(async () => undefined), stop: vi.fn(async () => false), finish: vi.fn(async () => undefined), save: vi.fn(async () => 'g1'), ask };
const answer: CoachAnswer = { session_id: 'c1', said: 'I want to read', reply: { kind: 'ask', say: 'When are you free?', choices: [] }, turns_left: 7 };

/** Room beside the page for a window, or a phone. */
const screenWith = (room: boolean) => vi.stubGlobal('matchMedia', (query: string) => ({ matches: room && query.includes('700px'), addEventListener: () => undefined, removeEventListener: () => undefined }));
beforeEach(() => { vi.clearAllMocks(); localStorage.clear(); screenWith(false); ask.mockResolvedValue(answer); });
afterEach(async () => {
  const close = screen.queryByRole('button', { name: 'Close the coach' });
  if (close) await act(async () => { fireEvent.click(close); });
  cleanup(); vi.unstubAllGlobals();
});

function show(state: CoachState | Error, at = '/today') {
  if (state instanceof Error) api.state.mockRejectedValue(state); else api.state.mockResolvedValue(state);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(profileKey(USER.id), { id: USER.id, time_zone: 'Africa/Lagos' });
  if (!(state instanceof Error)) client.setQueryData(coachKey(USER.id), state);
  for (const month of [monthStart(new Date()), nextMonthStart(new Date())]) client.setQueryData(goalsKey(SPACE.id, USER.id, month), []);
  const router = createMemoryRouter([{
    element: <><main id="main"><Link to="/grow">Grow</Link><Outlet /></main><CoachDock /></>,
    children: [{ path: '/goals/coach', element: <OldAddress /> }, { path: '/goals', element: <CoachOffer /> }, { path: '*', element: <p>a page</p> }],
  }], { initialEntries: [at] });
  render(
    <QueryClientProvider client={client}><AuthContext.Provider value={{ status: 'signed-in', user: USER }}><SpaceContext.Provider value={SPACE}><CoachApiContext.Provider value={api}>
      <RouterProvider router={router} />
    </CoachApiContext.Provider></SpaceContext.Provider></AuthContext.Provider></QueryClientProvider>);
  return router;
}
const button = () => document.querySelector<HTMLButtonElement>('[data-coach-button]');
const panel = () => screen.queryByRole('dialog', { name: 'Plan with me' });
const tap = async () => { await act(async () => { fireEvent.click(button()!); }); return screen.findByRole('dialog', { name: 'Plan with me' }); };

it('the button is on every page while the coach is open to them, and nowhere while it isn’t', async () => {
  for (const page of ['/today', '/goals', '/community', '/grow/quran', '/you', '/you/membership']) { show(open, page); expect(button(), page).toBeTruthy(); cleanup(); }
  for (const state of [shut, { ...open, agreed: null, full: true }]) { show(state); expect(button()).toBeNull(); cleanup(); }
  show(new Error('no line'));
  await waitFor(() => expect(api.state).toHaveBeenCalled());
  expect(button()).toBeNull();
});

it('it isn’t over a page’s own bar, a full screen or the admin pages', () => {
  for (const page of ['/admin/members', '/welcome/2', '/today/close', '/goals/new', '/goals/abc/edit', '/grow/quran/read', '/community/new', '/community/post/1', '/community/family']) { show(open, page); expect(button(), page).toBeNull(); cleanup(); }
});

it('a phone: it opens over the page, and the phone’s Back button closes it', async () => {
  const router = show(open, '/you?tab=a');
  expect((await tap()).getAttribute('aria-modal')).toBe('true');
  expect(screen.getByText('a page')).toBeTruthy();
  expect(button()!.hidden).toBe(true);
  await act(() => router.navigate(-1));
  expect(panel()).toBeNull();
  expect(router.state.location.pathname + router.state.location.search).toBe('/you?tab=a');
  // And its own button does the same, leaving nothing behind in the history.
  await tap();
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Close the coach' })); });
  expect(panel()).toBeNull();
  expect(router.state.location.state).toBeNull();
});

it('put away while it thinks: the answer still arrives, the button says so, and it’s there when they come back', async () => {
  let done: (value: CoachAnswer) => void = () => undefined;
  ask.mockReturnValue(new Promise((resolve) => { done = resolve; }));
  show(open);
  await tap();
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'I want to read' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  fireEvent.keyDown(panel()!, { key: 'Escape' });
  await waitFor(() => expect(panel()).toBeNull());
  await act(async () => { done(answer); });
  expect(button()!.getAttribute('aria-label')).toBe('The coach has answered');
  await tap();
  expect(screen.getByText('When are you free?')).toBeTruthy();
  expect(ask).toHaveBeenCalledTimes(1);
});

it('today’s time was used up: it doesn’t still say so the next time they open it', async () => {
  ask.mockRejectedValueOnce(new CoachError('today'));
  show(open);
  await tap();
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'I want to read' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  await screen.findByText('That’s all for today');
  fireEvent.click(screen.getByRole('button', { name: 'Close the coach' }));
  await waitFor(() => expect(panel()).toBeNull());
  await tap();
  expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('I want to read');
});

it('with room beside the page: a window that stays while they move about', async () => {
  screenWith(true);
  const router = show(open);
  expect((await tap()).getAttribute('aria-modal')).toBeNull();
  await act(async () => { fireEvent.click(screen.getByText('Grow')); });
  expect(router.state.location.pathname).toBe('/grow');
  expect(panel()).toBeTruthy();
});

it('the row on Goals and the old address open the same coach', async () => {
  let router = show(open, '/goals');
  await act(async () => { fireEvent.click(screen.getByText('Say what you want. The coach suggests small daily actions.')); });
  expect(await screen.findByRole('dialog', { name: 'Plan with me' })).toBeTruthy();
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Close the coach' })); });
  cleanup();
  router = show(open, '/goals/coach?from=plan');
  expect(await screen.findByRole('dialog', { name: 'Plan with me' })).toBeTruthy();
  expect(router.state.location.pathname).toBe('/goals/plan');
});

it('not one of the people it’s open to: the address by hand goes to Goals, and says nothing about a coach', async () => {
  const router = show(shut, '/goals/coach');
  await waitFor(() => expect(router.state.location.pathname).toBe('/goals'));
  await waitFor(() => expect(router.state.location.state?.coach).toBeUndefined());
  expect(panel()).toBeNull();
  expect(document.body.textContent).not.toMatch(/coach|plan with me/i);
});

it('they can move the button to the other side, and it stays there', async () => {
  show(open);
  await tap();
  fireEvent.click(screen.getByRole('button', { name: 'About' }));
  fireEvent.click(screen.getByRole('button', { name: 'Move the coach’s button to the left' }));
  cleanup();
  show(open);
  expect(button()!.dataset.side).toBe('left');
});
