// JOIN-DIRECT (#27, Reviewer 22 Dec): at launch a newcomer joins WMT from the app, with no invite link. Signed in and in no
// group: "Join WMT 2027" while sign-ups are open, and straight in if she tapped "Open the app" after saving her place.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as auth from '../../lib/auth';
import * as joinDirect from '../../lib/joinDirect';
import * as joinOpen from '../../lib/joinOpen';
import { setNext } from '../../app/next';
import { JoinSeason } from '../website/JoinSeason';
import { TEST_SPACE, renderApp } from '../../test/renderApp';

vi.mock('../../lib/auth', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/auth')>();
  return { ...real, signOut: vi.fn(), sendCode: vi.fn(), verifyCode: vi.fn(), signInWithGoogle: vi.fn() };
});
vi.mock('../../lib/joinDirect', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/joinDirect')>();
  return { ...real, joinOpenSeason: vi.fn() };
});
const signedOut: auth.AuthState = { status: 'signed-out', user: null };
let open = true;
beforeEach(() => {
  open = true;
  vi.spyOn(joinOpen, 'useJoinOpen').mockImplementation(() => ({ open, known: true, closed: !open }));
});
afterEach(() => { vi.clearAllMocks(); vi.restoreAllMocks(); window.localStorage.clear(); window.sessionStorage.clear(); });

describe('JOIN-DIRECT: signed in, in no group', () => {
  it('while sign-ups are open: one main button, Join WMT 2027, which joins and opens the app', async () => {
    const user = userEvent.setup();
    vi.mocked(joinDirect.joinOpenSeason).mockResolvedValue(TEST_SPACE.id);
    const view = renderApp('/today', { spaces: [] });
    expect(await screen.findByRole('heading', { name: "You're signed in" })).toBeTruthy();
    expect(screen.queryByText(/Space/)).toBeNull();
    expect(joinDirect.joinOpenSeason).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Join WMT 2027' }));
    expect(joinDirect.joinOpenSeason).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/today'));
  });

  it('after "Open the app" on the Join page: joined with no other step', async () => {
    vi.mocked(joinDirect.joinOpenSeason).mockResolvedValue(TEST_SPACE.id);
    joinDirect.keepJoinIntent();
    renderApp('/today', { spaces: [] });
    await waitFor(() => expect(joinDirect.joinOpenSeason).toHaveBeenCalledTimes(1));
  });

  // FIRST-MINUTES (#27, 23 Dec): she saw the "Join WMT 2027" choice, then "Joining…", then an empty Today, on the way in.
  it('after "Open the app": joining from the first moment, before anyone has said whether sign-ups are open', async () => {
    vi.mocked(joinOpen.useJoinOpen).mockImplementation(() => ({ open: false, known: false, closed: false }));
    vi.mocked(joinDirect.joinOpenSeason).mockReturnValue(new Promise(() => {}));
    joinDirect.keepJoinIntent();
    renderApp('/today', { spaces: [] });
    expect(((await screen.findByRole('button', { name: 'Joining…' })) as HTMLButtonElement).disabled).toBe(true);
    expect(joinDirect.joinOpenSeason).toHaveBeenCalledTimes(1);
  });

  it('after "Open the app", with sign-ups closed after all: says when they open, not that something failed', async () => {
    open = false;
    joinDirect.keepJoinIntent();
    renderApp('/today', { spaces: [] });
    expect(await screen.findByText(/Sign-ups for WMT 2027 open/)).toBeTruthy();
    expect(joinDirect.joinOpenSeason).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('an invite link she opened wins: no join from here', async () => {
    joinDirect.keepJoinIntent();
    setNext('/invite/abc123');
    renderApp('/today', { spaces: [] });
    await screen.findByRole('heading', { name: "You're signed in" });
    expect(joinDirect.joinOpenSeason).not.toHaveBeenCalled();
  });

  it('no place saved for this email: says why, and the button saves it first, keeping the wish to join', async () => {
    const user = userEvent.setup();
    vi.mocked(joinDirect.joinOpenSeason).mockRejectedValue(new joinDirect.JoinDirectError('place_needed'));
    renderApp('/today', { spaces: [] });
    await user.click(await screen.findByRole('button', { name: 'Join WMT 2027' }));
    // #750 UX pass: it opens with the point, the email she is signed in with on its own line, then what to do.
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(
      'No place is saved foramina@example.testSave your place with this email. It takes a minute, and your family needs your WhatsApp number.');
    expect(alert.querySelector('strong')?.textContent).toBe('amina@example.test');
    // The "Join WMT 2027 to set your goals" lead isn't shown: she can't join until her place is saved.
    expect(screen.queryByText(/to set your goals and start/)).toBeNull();
    const save = screen.getByRole('link', { name: 'Save my place' });
    expect(save.getAttribute('href')).toBe('/join/2027');
    expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull();
    fireEvent.click(save);
    expect(joinDirect.readJoinIntent()).toBe('2027');
    // The email goes to the form through this tab's storage, never the address bar.
    expect(window.sessionStorage.getItem('wmt.join-email')).toBe('amina@example.test');
  });

  it('saved it with another email: "Use a different account" signs out and keeps the wish to join', async () => {
    const user = userEvent.setup();
    vi.mocked(joinDirect.joinOpenSeason).mockRejectedValue(new joinDirect.JoinDirectError('place_needed'));
    renderApp('/today', { spaces: [] });
    await user.click(await screen.findByRole('button', { name: 'Join WMT 2027' }));
    await user.click(await screen.findByRole('button', { name: 'Use a different account' }));
    await waitFor(() => expect(auth.signOut).toHaveBeenCalledTimes(1));
    expect(joinDirect.readJoinIntent()).toBe('2027');
    expect(window.sessionStorage.getItem('wmt.join-email')).toBeNull();
  });

  it('while sign-ups are closed: says when they open, and no join button', async () => {
    open = false;
    joinDirect.keepJoinIntent();
    renderApp('/today', { spaces: [] });
    expect(await screen.findByText(/Sign-ups for WMT 2027 open/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Join WMT 2027' })).toBeNull();
    expect(joinDirect.joinOpenSeason).not.toHaveBeenCalled();
  });
});

describe('JOIN-DIRECT: sign-in and the saved place', () => {
  it('"Save my place" from the app: the form starts with her email, once', async () => {
    joinDirect.keepJoinEmail('amina@example.test');
    const view = render(<MemoryRouter initialEntries={['/join/2027']}><Routes><Route path="/join/:season" element={<JoinSeason />} /></Routes></MemoryRouter>);
    expect((await screen.findByLabelText('Email') as HTMLInputElement).value).toBe('amina@example.test');
    expect(window.sessionStorage.getItem('wmt.join-email')).toBeNull();
    view.unmount();
    render(<MemoryRouter initialEntries={['/join/2027']}><Routes><Route path="/join/:season" element={<JoinSeason />} /></Routes></MemoryRouter>);
    expect((await screen.findByLabelText('Email') as HTMLInputElement).value).toBe('');
  });

  it('sign-in, when she came to join: says so, Google first', async () => {
    joinDirect.keepJoinIntent();
    renderApp('/signin', { auth: signedOut });
    expect(await screen.findByRole('heading', { name: 'Join WMT 2027' })).toBeTruthy();
    const buttons = screen.getAllByRole('button').map((b) => b.textContent);
    expect(buttons.indexOf('Continue with Google')).toBeLessThan(buttons.indexOf('Send me a code'));
  });

  it('"Your place is saved" opens the app, and keeps the wish to join', async () => {
    vi.stubEnv('VITE_WEBSITE_REGISTRATION_URL', 'https://registration.example.test');
    vi.stubGlobal('fetch', async () => Response.json({ ok: true }));
    render(<MemoryRouter initialEntries={['/join/2027']}><Routes><Route path="/join/:season" element={<JoinSeason />} /></Routes></MemoryRouter>);
    fireEvent.change(await screen.findByLabelText('First name'), { target: { value: 'Example' } });
    fireEvent.change(screen.getByLabelText('WhatsApp number'), { target: { value: '0801 234 5678' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'example@example.test' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Study' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save my place' }));
    await screen.findByRole('heading', { level: 1, name: 'Your place is saved' });
    const openApp = screen.getByRole('link', { name: 'Open the app' });
    expect(openApp.getAttribute('href')).toBe('/today');
    fireEvent.click(openApp);
    expect(joinDirect.readJoinIntent()).toBe('2027');
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
});

