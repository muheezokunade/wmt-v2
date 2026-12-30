import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, Link, Outlet, RouterProvider } from 'react-router-dom';
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { safeWhileAway } from '../app/appUpdate';
import { SpaceContext } from '../app/space';
import { AuthContext } from '../lib/auth';
import { CoachApiContext, CoachError, coachKey, type CoachAnswer, type CoachAsk, type CoachState } from '../lib/coach';
import { COACH_VERSION } from '../lib/coachWords';
import { forgetGoalDrafts, readKept } from '../lib/goalDrafts';
import { goalsKey, monthStart, nextMonthStart } from '../lib/goals';
import { profileKey } from '../lib/you';
import { Component as OldAddress } from '../routes/goals/CoachOpen';
import '../routes/goals/CoachPanel';
import { CoachButton } from '../routes/you/CoachButton';
import { CoachDock } from './CoachDock';
import { CoachOffer } from './CoachOffer';

// COACH-BUTTON: the coach's button on every page, and the sheet or window it opens.
const USER = { id: 'u1', email: 'member@example.test' };
const SPACE = { id: 's1', slug: 'wmt', name: 'WMT', role: 'member' as const };
const open: CoachState = { open: true, agreed: COACH_VERSION, full: false, session: null };
const shut: CoachState = { ...open, open: false, agreed: null };
const ask = vi.fn<(turn: CoachAsk) => Promise<CoachAnswer>>();
const api = { state: vi.fn<() => Promise<CoachState>>(), agree: vi.fn(async () => undefined), stop: vi.fn(async () => false), finish: vi.fn(async () => undefined), save: vi.fn(async () => 'g1'), ask, report: vi.fn(async () => 'sent' as const), setPast: vi.fn(async () => undefined), setSums: vi.fn(async () => undefined), sums: vi.fn(async () => ({ today: '2027-01-20', sums: [] })), past: vi.fn<(space: string) => Promise<string[]>>(async () => []), buttonOff: vi.fn<(user: string) => Promise<boolean | null>>(async () => false), setButtonOff: vi.fn<(user: string, off: boolean) => Promise<void>>(async () => undefined) };
const answer: CoachAnswer = { session_id: 'c1', said: 'I want to read', reply: { kind: 'ask', say: 'When are you free?', choices: [] }, turns_left: 7 };

/** Room beside the page for a window, or a phone. */
const screenWith = (room: boolean) => vi.stubGlobal('matchMedia', (query: string) => ({ matches: room && query.includes('700px'), addEventListener: () => undefined, removeEventListener: () => undefined }));
beforeEach(() => { vi.clearAllMocks(); api.buttonOff.mockReset().mockResolvedValue(false); api.setButtonOff.mockReset().mockResolvedValue(undefined); localStorage.clear(); screenWith(false); ask.mockResolvedValue(answer); });
afterEach(async () => {
  const close = screen.queryByRole('button', { name: 'Close the coach' });
  if (close) await act(async () => { fireEvent.click(close); });
  cleanup(); vi.unstubAllGlobals();
});

/** Another account on the same screen, or nobody. */
let signIn: (who: typeof USER | null) => void = () => undefined;
const NEXT = { id: 'u2', email: 'next@example.test' };

/** `heard`: the app already has the coach's state, as after Goals. */
function show(state: CoachState | Error, at = '/today', heard = true, off: boolean | 'unknown' = false) {
  if (state instanceof Error) api.state.mockRejectedValue(state); else api.state.mockResolvedValue(state);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(profileKey(USER.id), { id: USER.id, time_zone: 'Africa/Lagos' });
  if (heard && !(state instanceof Error)) { client.setQueryData(coachKey(USER.id), state); if (off !== 'unknown') client.setQueryData(['coach-button-off', USER.id], off); }
  for (const month of [monthStart(new Date()), nextMonthStart(new Date())]) client.setQueryData(goalsKey(SPACE.id, USER.id, month), []);
  const router = createMemoryRouter([{
    element: <><main id="main"><Link to="/grow">Grow</Link><Outlet /></main><CoachDock /></>,
    children: [{ path: '/writing', element: <label>Their page<input /></label> }, { path: '/you/settings', element: <CoachButton userId={USER.id} /> }, { path: '/goals/coach', element: <OldAddress /> }, { path: '/goals', element: <CoachOffer /> }, { path: '*', element: <p>a page</p> }],
  }], { initialEntries: [at] });
  const App = () => {
    const [who, setWho] = useState<typeof USER | null>(USER);
    signIn = setWho;
    return (
    <QueryClientProvider client={client}><AuthContext.Provider value={who ? { status: 'signed-in', user: who } : { status: 'signed-out', user: null }}><SpaceContext.Provider value={SPACE}><CoachApiContext.Provider value={api}>
      <RouterProvider router={router} />
    </CoachApiContext.Provider></SpaceContext.Provider></AuthContext.Provider></QueryClientProvider>);
  };
  render(<App />);
  return router;
}
const button = () => document.querySelector<HTMLButtonElement>('[data-coach-button]');
const panel = () => screen.queryByRole('dialog', { name: 'Plan with me' });
const tap = async () => { await act(async () => { fireEvent.click(button()!); }); return screen.findByRole('dialog', { name: 'Plan with me' }); };

it('the button is on every page while the coach is open to them, and nowhere while it isn’t', async () => {
  for (const page of ['/today', '/goals', '/community', '/grow/quran', '/you', '/you/membership']) { show(open, page); expect(button(), page).toBeTruthy(); cleanup(); }
  for (const state of [shut, { ...open, agreed: null, full: true }]) { show(state); expect(button()).toBeNull(); cleanup(); }
  localStorage.clear();
  show(new Error('no line'));
  await waitFor(() => expect(api.state).toHaveBeenCalled());
  expect(button()).toBeNull();
});

it('it isn’t over a page’s own bar, a full screen or the admin pages', () => {
  for (const page of ['/admin/members', '/welcome/2', '/today/close', '/today/missed/2026-12-27', '/today/item/1', '/you/grace/pause', '/goals/new', '/goals/abc/edit', '/goals/abc/change/1', '/grow/quran/read', '/grow/quran/focus', '/community/new', '/community/post/1', '/community/family']) { show(open, page); expect(button(), page).toBeNull(); cleanup(); }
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
  // Put away, it doesn't hold back an update while the app is out of sight.
  expect(safeWhileAway(document, '/today')).toBe(true);
  await tap();
  expect(safeWhileAway(document, '/today')).toBe(false);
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

it('its words are beside it until they’ve opened it twice, then only the picture', async () => {
  for (const words of [true, true, false]) {
    show(open);
    expect(button()!.textContent).toBe(words ? 'Plan with me' : '');
    expect(button()!.getAttribute('aria-label')).toBe('Plan with me');
    await tap();
    fireEvent.click(screen.getByRole('button', { name: 'Close the coach' }));
    await waitFor(() => expect(panel()).toBeNull());
    cleanup();
  }
});

it('while the page scrolls it’s out of the way, and it comes back when the page is still', async () => {
  show(open);
  expect(button()!.dataset.away).toBeUndefined();
  act(() => { window.dispatchEvent(new Event('scroll')); });
  expect(button()!.dataset.away).toBe('true');
  await waitFor(() => expect(button()!.dataset.away).toBeUndefined());
});

it('the database is asked for the button at most once a day, and Goals’ own answer counts', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-28T09:00:00') });
  try {
    const visit = async (state: CoachState) => { cleanup(); show(state, '/today', false); await act(async () => { await Promise.resolve(); }); };
    await visit(open);
    await waitFor(() => expect(button()).toBeTruthy());
    expect(api.state).toHaveBeenCalledTimes(1);
    await visit(open);
    expect(button()).toBeTruthy();
    expect(api.state).toHaveBeenCalledTimes(1);
    // Goals asks as before. It's closed now, and the button hears it.
    cleanup();
    show(shut, '/goals', false);
    await waitFor(() => expect(button()).toBeNull());
    expect(api.state).toHaveBeenCalledTimes(2);
    await visit(open);
    expect(button()).toBeNull();
    expect(api.state).toHaveBeenCalledTimes(2);
    vi.setSystemTime(new Date('2026-12-29T00:05:00'));
    await visit(open);
    await waitFor(() => expect(button()).toBeTruthy());
    expect(api.state).toHaveBeenCalledTimes(3);
    // And nothing is left on the phone once they sign out.
    forgetGoalDrafts(USER.id);
    expect(JSON.stringify(localStorage)).not.toContain(USER.id);
  } finally { vi.useRealTimers(); }
});

it('what they were writing on the page is still there after the coach', async () => {
  for (const room of [false, true]) {
    screenWith(room);
    show(open, '/writing');
    const field = screen.getByLabelText('Their page') as HTMLInputElement;
    fireEvent.change(field, { target: { value: 'half a sentence' } });
    await tap();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Close the coach' })); });
    expect(screen.getByLabelText('Their page')).toBe(field);
    expect(field.value).toBe('half a sentence');
    cleanup();
  }
});

it('with no connection the button makes way for the offline bar', () => {
  vi.stubGlobal('navigator', { ...navigator, onLine: false });
  show(open);
  expect(button()).toBeNull();
});

it('nothing about the page underneath is sent, and nothing more than before', async () => {
  for (const page of ['/today', '/you/grace', '/community?tab=questions', '/writing']) {
    ask.mockClear();
    show(open, page);
    await tap();
    const box = screen.getAllByRole('textbox').at(-1)!;
    fireEvent.change(box, { target: { value: 'I want to read' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(1));
    expect(ask.mock.calls[0], page).toEqual([{ spaceId: 's1', sessionId: null, turnId: expect.stringMatching(/^[0-9a-f-]{36}$/), month: expect.stringMatching(/^\d{4}-\d\d-01$/), areas: [], goalIds: [], text: 'I want to read' }]);
    cleanup();
  }
});

it('a shared computer: open in its window, they sign out, someone else signs in: no coach', async () => {
  screenWith(true);
  show(open);
  await tap();
  await act(async () => { signIn(null); });
  expect(panel()).toBeNull();
  await act(async () => { signIn(NEXT); });
  expect(panel()).toBeNull();
  // Nor for the first when they're back: they left it.
  await act(async () => { signIn(USER); });
  expect(panel()).toBeNull();
});

it.each([['in the window', true], ['on a phone', false]])('another account takes over %s: nothing of the first one’s is on the screen, and it’s still theirs', async (_where, room) => {
  screenWith(room);
  show(open);
  await tap();
  fireEvent.change(await screen.findByRole('textbox'), { target: { value: 'I want to read more' } });
  await act(async () => { signIn(NEXT); });
  expect(panel()).toBeNull();
  expect(document.body.innerHTML).not.toContain('I want to read more');
  expect(screen.queryByDisplayValue('I want to read more')).toBeNull();
  await act(async () => { signIn(USER); });
  if (!panel()) await tap();
  expect(((await screen.findByRole('textbox')) as HTMLTextAreaElement).value).toBe('I want to read more');
});

it('a phone: Tab goes round what can be seen, and never out of the sheet', async () => {
  show(open);
  const sheet = await tap();
  const all = [...sheet.querySelectorAll<HTMLElement>(':is(button, input, select, textarea):not(:disabled), a[href]')];
  const last = all[all.length - 1]!;
  const before = all[all.length - 2]!;
  // The last one is folded away.
  for (const el of all) el.checkVisibility = () => el !== last;
  before.focus();
  fireEvent.keyDown(before, { key: 'Tab' });
  expect(document.activeElement).toBe(all[0]);
});

// COACH-BUTTON-OFF -----------------------------------------------------------------------------------------------------
const theSwitch = () => screen.queryByRole('switch', { name: 'Show the coach button' });

it('turned off in Settings: gone at once, their chat and agreement untouched, and Goals still opens the coach', async () => {
  const router = show({ ...open, session: { id: 'c1', month: nextMonthStart(new Date()), turns: [{ id: 't1', said: 'I want to read', reply: answer.reply }], turns_left: 7 } }, '/you/settings');
  expect(theSwitch()!.getAttribute('aria-checked')).toBe('true');
  expect(theSwitch()!.getAttribute('aria-describedby')).toBeTruthy();
  expect(screen.getByText('It’s the round button on your pages. You can always open the coach from Goals.')).toBeTruthy();
  expect(button()).toBeTruthy();
  fireEvent.click(theSwitch()!);
  await waitFor(() => expect(button()).toBeNull());
  await waitFor(() => expect(theSwitch()!.getAttribute('aria-checked')).toBe('false'));
  expect(api.setButtonOff.mock.calls).toEqual([[USER.id, true]]);
  expect(api.stop).not.toHaveBeenCalled();
  for (const page of ['/today', '/community', '/you', '/goals']) { await act(() => router.navigate(page)); expect(button(), page).toBeNull(); }
  fireEvent.click(screen.getByRole('button', { name: /Carry on with the coach/ }));
  expect(await screen.findByRole('dialog', { name: 'Plan with me' })).toBeTruthy();
  expect(screen.getByText('I want to read')).toBeTruthy();
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Close the coach' })); });
  expect(button()).toBeNull();
  // And on again.
  await act(() => router.navigate('/you/settings'));
  fireEvent.click(theSwitch()!);
  await waitFor(() => expect(button()).toBeTruthy());
  expect(api.setButtonOff.mock.calls[1]).toEqual([USER.id, false]);
});

it('it couldn’t be saved: the button and the switch go back, and it says so', async () => {
  api.setButtonOff.mockRejectedValueOnce(new Error('no line'));
  show(open, '/you/settings');
  fireEvent.click(theSwitch()!);
  expect((await screen.findByRole('alert')).textContent).toBe('Not saved. Check your connection and try again.');
  expect(theSwitch()!.getAttribute('aria-checked')).toBe('true');
  expect(button()).toBeTruthy();
});

it('while the setting is on its way the button never flashes at somebody who turned it off', async () => {
  let heard: (off: boolean | null) => void = () => undefined;
  const slow = () => api.buttonOff.mockReturnValueOnce(new Promise((resolve) => { heard = resolve; }));
  // A new phone: nothing is known yet.
  slow();
  show(open, '/today', true, 'unknown');
  expect(button()).toBeNull();
  await act(async () => { heard(true); });
  await waitFor(() => expect(JSON.stringify(readKept())).toContain('coach-button-off":true'));
  expect(button()).toBeNull();
  cleanup();
  // The next time, the phone remembers: also when the answer never comes.
  api.buttonOff.mockRejectedValueOnce(new Error('no line'));
  show(open, '/today', true, 'unknown');
  expect(button()).toBeNull();
  await waitFor(() => expect(api.buttonOff).toHaveBeenCalledTimes(2));
  await act(() => new Promise((done) => { window.setTimeout(done, 20); }));
  expect(button()).toBeNull();
  cleanup();
  // Turned on again from another phone: it's back once we've heard, and there from the start after that.
  slow();
  show(open, '/today', true, 'unknown');
  expect(button()).toBeNull();
  await act(async () => { heard(false); });
  await waitFor(() => expect(button()).toBeTruthy());
  cleanup();
  slow();
  show(open, '/today', true, 'unknown');
  expect(button()).toBeTruthy();
  // Theirs alone, and gone from the phone when they sign out.
  forgetGoalDrafts(USER.id);
  expect(JSON.stringify(localStorage)).not.toContain(USER.id);
});

it('it couldn’t be read, or the database has no such setting yet: the button is there, never an error', async () => {
  api.buttonOff.mockRejectedValue(new Error('no line'));
  show(open, '/you/settings', true, 'unknown');
  await waitFor(() => expect(button()).toBeTruthy());
  cleanup();
  localStorage.clear();
  api.buttonOff.mockResolvedValue(null);
  show(open, '/you/settings', true, 'unknown');
  await waitFor(() => expect(button()).toBeTruthy());
  expect(theSwitch()).toBeNull();
  expect(screen.queryByRole('alert')).toBeNull();
});

it('someone the coach isn’t offered to: no switch, and nothing asked', async () => {
  for (const state of [shut, { ...open, agreed: null, full: true }]) {
    show(state, '/you/settings', true, 'unknown');
    await act(async () => undefined);
    expect(theSwitch()).toBeNull();
    cleanup();
  }
  expect(api.buttonOff).not.toHaveBeenCalled();
});

it.each([['on a phone', false], ['in the window', true]])('from the coach’s own page %s: a row goes to that switch, and the coach is put away', async (_where, room) => {
  screenWith(room);
  const router = show(open);
  await tap();
  fireEvent.click(await screen.findByRole('button', { name: 'About' }));
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Hide the coach button/ })); });
  expect(router.state.location.pathname + router.state.location.hash).toBe('/you/settings#coach-button');
  expect(panel()).toBeNull();
  expect(screen.queryByRole('dialog', { name: 'About the coach' })).toBeNull();
  await waitFor(() => expect(document.activeElement).toBe(theSwitch()));
  expect(api.setButtonOff).not.toHaveBeenCalled();
  expect(api.stop).not.toHaveBeenCalled();
});
