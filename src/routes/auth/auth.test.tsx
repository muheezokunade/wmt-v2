import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { onlineManager } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as auth from '../../lib/auth';
import * as spaces from '../../lib/spaces';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';
import { peekNext, safePath } from '../../app/next';
import { authStorage, hasSavedSession, honourOldChoice, setStaySignedIn } from '../../lib/auth/storage';

vi.mock('../../lib/auth', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/auth')>();
  return { ...real, sendCode: vi.fn(), verifyCode: vi.fn(), signInWithGoogle: vi.fn(), signOut: vi.fn() };
});
vi.mock('../../lib/spaces', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/spaces')>();
  return { ...real, joinSpace: vi.fn(), inviteStatus: vi.fn().mockResolvedValue(null) };
});

const signedOut: auth.AuthState = { status: 'signed-out', user: null };

beforeEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  vi.mocked(auth.sendCode).mockResolvedValue();
  vi.mocked(auth.verifyCode).mockResolvedValue();
});
afterEach(() => vi.clearAllMocks());

describe('sign in (07 C20)', () => {
  it('sends a signed-out visitor from a tab to sign in, and remembers where they were going', async () => {
    renderApp('/goals/year', { auth: signedOut });
    expect(await screen.findByRole('heading', { level: 1, name: 'As salaamu alaykum' })).toBeTruthy();
    expect(peekNext()).toBe('/goals/year');
    expect(screen.getByRole('button', { name: 'Continue with Google' })).toBeTruthy();
  });

  it('emails a code, then signs in with the 8 digits and stays signed in by default', async () => {
    const user = userEvent.setup();
    renderApp('/signin', { auth: signedOut });
    await user.type(await screen.findByLabelText('Email'), ' Amina@Example.test ');
    await user.click(screen.getByRole('button', { name: 'Send me a code' }));
    expect(auth.sendCode).toHaveBeenCalledWith('amina@example.test');

    expect(await screen.findByRole('heading', { name: 'Check your email' })).toBeTruthy();
    expect(screen.getByText(/a•••••@example\.test/)).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Stay signed in on this phone' }).getAttribute('aria-checked')).toBe('true');
    await user.type(screen.getByLabelText('8-digit code'), '12345678');
    await waitFor(() => expect(auth.verifyCode).toHaveBeenCalledWith('amina@example.test', '12345678', true));
  });

  it('can sign in on a shared phone, for this visit only', async () => {
    const user = userEvent.setup();
    window.sessionStorage.setItem('wmt.signin.email', 'amina@example.test');
    renderApp('/signin/code', { auth: signedOut });
    await user.click(await screen.findByRole('switch', { name: 'Stay signed in on this phone' }));
    await user.type(screen.getByLabelText('8-digit code'), '87654321');
    await waitFor(() => expect(auth.verifyCode).toHaveBeenCalledWith('amina@example.test', '87654321', false));
  });

  it('takes a pasted code with spaces and words around it (iPhone)', async () => {
    const user = userEvent.setup();
    window.sessionStorage.setItem('wmt.signin.email', 'amina@example.test');
    renderApp('/signin/code', { auth: signedOut });
    await user.click(await screen.findByLabelText('8-digit code'));
    await user.paste('Your code is 1234 5678');
    await waitFor(() => expect(auth.verifyCode).toHaveBeenCalledWith('amina@example.test', '12345678', true));
  });

  it('has a visible Paste code button that reads the clipboard', async () => {
    const user = userEvent.setup();
    window.sessionStorage.setItem('wmt.signin.email', 'amina@example.test');
    renderApp('/signin/code', { auth: signedOut });
    await navigator.clipboard.writeText('Your WMT code: 6543 2109');
    await user.click(await screen.findByRole('button', { name: 'Paste code' }));
    await waitFor(() => expect(auth.verifyCode).toHaveBeenCalledWith('amina@example.test', '65432109', true));
  });

  it('says so when the clipboard has no code', async () => {
    const user = userEvent.setup();
    window.sessionStorage.setItem('wmt.signin.email', 'amina@example.test');
    renderApp('/signin/code', { auth: signedOut });
    await navigator.clipboard.writeText('hello');
    await user.click(await screen.findByRole('button', { name: 'Paste code' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/no 8-digit code/);
    expect(auth.verifyCode).not.toHaveBeenCalled();
  });

  it('is one plain, visible field (iPhone only offers Paste on a field it can see)', async () => {
    window.sessionStorage.setItem('wmt.signin.email', 'amina@example.test');
    renderApp('/signin/code', { auth: signedOut });
    const field = (await screen.findByLabelText('8-digit code')) as HTMLInputElement;
    expect(field.tagName).toBe('INPUT');
    expect(field.getAttribute('autocomplete')).toBe('one-time-code');
    expect(field.getAttribute('inputmode')).toBe('numeric');
    expect(field.placeholder).toBe('········');
    expect(screen.queryByText('Tip: press and hold the box, then tap Paste.')).toBeNull(); // finding 41: one way to say it
  });

  it('when the phone refuses the clipboard, focuses the field and says how to paste there', async () => {
    const user = userEvent.setup();
    window.sessionStorage.setItem('wmt.signin.email', 'amina@example.test');
    renderApp('/signin/code', { auth: signedOut });
    const field = await screen.findByLabelText('8-digit code');
    const read = vi.spyOn(navigator.clipboard, 'readText').mockRejectedValue(new Error('NotAllowedError'));
    (document.activeElement as HTMLElement | null)?.blur();
    await user.click(screen.getByRole('button', { name: 'Paste code' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Press and hold the box above, then tap Paste. Or type the code.');
    expect(document.activeElement).toBe(field);
    read.mockRestore();
  });

  it('says so when the code is wrong', async () => {
    const user = userEvent.setup();
    vi.mocked(auth.verifyCode).mockRejectedValue(new auth.SignInError('bad-code', 'Token has expired or is invalid'));
    window.sessionStorage.setItem('wmt.signin.email', 'amina@example.test');
    renderApp('/signin/code', { auth: signedOut });
    await user.type(await screen.findByLabelText('8-digit code'), '00000000');
    expect((await screen.findByRole('alert')).textContent).toMatch(/wrong or has expired/);
    // The same code can't work again: a new one is the way on.
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  // #27, 23 Dec: with a dropped line the screen said "try again" and had nothing to tap.
  it('a dropped line: Try again sends the same code, not another email', async () => {
    const user = userEvent.setup();
    vi.mocked(auth.verifyCode).mockRejectedValueOnce(new auth.SignInError('network', 'Failed to fetch'));
    window.sessionStorage.setItem('wmt.signin.email', 'amina@example.test');
    renderApp('/signin/code', { auth: signedOut });
    await user.type(await screen.findByLabelText('8-digit code'), '12345678');
    expect((await screen.findByRole('alert')).textContent).toBe('No connection. Check your internet and try again.');
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(auth.verifyCode).toHaveBeenCalledTimes(2);
    expect(auth.verifyCode).toHaveBeenLastCalledWith('amina@example.test', '12345678', true);
    expect(auth.sendCode).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('waits a minute before sending the code again', async () => {
    window.sessionStorage.setItem('wmt.signin.email', 'amina@example.test');
    window.sessionStorage.setItem('wmt.signin.sent_at', String(Date.now()));
    renderApp('/signin/code', { auth: signedOut });
    const resend = await screen.findByRole('button', { name: 'Send it again' });
    expect(resend.hasAttribute('disabled')).toBe(true);
    expect(screen.getByText(/in 1:00|in 0:5\d/)).toBeTruthy();
  });

  it('opens the code screen only after an email was entered', async () => {
    renderApp('/signin/code', { auth: signedOut });
    expect(await screen.findByRole('heading', { name: 'As salaamu alaykum' })).toBeTruthy();
  });
});

describe('A-07: 8-digit sign-in codes', () => {
  it('A-07: the code screen asks for an 8-digit code and signs in only once all 8 are in', async () => {
    const user = userEvent.setup();
    window.sessionStorage.setItem('wmt.signin.email', 'amina@example.test');
    renderApp('/signin/code', { auth: signedOut });
    const field = (await screen.findByLabelText('8-digit code')) as HTMLInputElement;
    expect(field.placeholder).toBe('········');
    await user.type(field, '123456');
    expect(auth.verifyCode).not.toHaveBeenCalled();
    await user.type(field, '78');
    await waitFor(() => expect(auth.verifyCode).toHaveBeenCalledWith('amina@example.test', '12345678', true));
  });

  it('A-07: a pasted 8-digit code with spaces and words around it signs in', async () => {
    const user = userEvent.setup();
    window.sessionStorage.setItem('wmt.signin.email', 'amina@example.test');
    renderApp('/signin/code', { auth: signedOut });
    await user.click(await screen.findByLabelText('8-digit code'));
    await user.paste('Your code is 1234 5678');
    await waitFor(() => expect(auth.verifyCode).toHaveBeenCalledWith('amina@example.test', '12345678', true));
  });

  it('A-07: until every project sends 8 digits, a whole 6-digit code arriving at once still signs in', async () => {
    const user = userEvent.setup();
    window.sessionStorage.setItem('wmt.signin.email', 'amina@example.test');
    renderApp('/signin/code', { auth: signedOut });
    await user.click(await screen.findByLabelText('8-digit code'));
    await user.paste('Your code is 123 456');
    await waitFor(() => expect(auth.verifyCode).toHaveBeenCalledWith('amina@example.test', '123456', true));
  });

  it('A-07: the Paste code button says so when the clipboard has no code', async () => {
    const user = userEvent.setup();
    window.sessionStorage.setItem('wmt.signin.email', 'amina@example.test');
    renderApp('/signin/code', { auth: signedOut });
    await navigator.clipboard.writeText('hello');
    await user.click(await screen.findByRole('button', { name: 'Paste code' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/no 8-digit code/);
  });
});

describe('the app gate (F-06)', () => {
  it('shows Today to a signed-in member of a Space', async () => {
    renderApp('/today');
    expect(await screen.findByRole('heading', { level: 1, name: 'Today' })).toBeTruthy();
  });

  it('tells someone signed in without a Space which email has no membership (NO-MEMBERSHIP)', async () => {
    renderApp('/today', { spaces: [] });
    expect(await screen.findByRole('heading', { name: "You're signed in" })).toBeTruthy();
    expect(screen.getByText(TEST_USER.email!).closest('p')?.textContent).toBe(`There’s no active WMT membership with ${TEST_USER.email}.`);
  });

  it('lets a member sign out from You', async () => {
    const user = userEvent.setup();
    vi.mocked(auth.signOut).mockResolvedValue();
    renderApp('/you');
    await user.click(await screen.findByRole('button', { name: /Sign out/ }));
    expect(auth.signOut).toHaveBeenCalled();
  });
});

describe('SIGN-IN (UX audit, 22 Dec)', () => {
  it('M-68: an invite link says so, with the group, before signing in', async () => {
    vi.mocked(spaces.inviteStatus).mockResolvedValue({ status: 'ok', name: 'We Move Tomorrow' });
    renderApp('/invite/abc123', { auth: signedOut });
    expect(await screen.findByRole('heading', { level: 1, name: 'You’ve been invited' })).toBeTruthy();
    expect(await screen.findByText(/Sign in to join We Move Tomorrow\. New here\? Signing in makes your account\./)).toBeTruthy();
    expect(spaces.inviteStatus).toHaveBeenCalledWith('abc123');
    expect(screen.queryByText(/Welcome back/)).toBeNull();
    expect(screen.queryByRole('link', { name: 'Join WMT 2027' })).toBeNull();
  });

  it('M-68: a bad invite link is named, and signing in still works', async () => {
    vi.mocked(spaces.inviteStatus).mockResolvedValue({ status: 'invite_not_found' });
    renderApp('/invite/nope', { auth: signedOut });
    expect((await screen.findByRole('alert')).textContent).toMatch(/We couldn't find this invite.*Already a member\? Sign in below\./);
    expect(screen.getByRole('button', { name: 'Send me a code' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Join WMT 2027' }).getAttribute('href')).toBe('/join/2027');
  });

  it('JOIN-SWITCH: while sign-ups are closed, the Join button says when they open', async () => {
    window.history.replaceState(null, '', '/?closed');
    try {
      renderApp('/signin', { auth: signedOut });
      expect((await screen.findByRole('link', { name: /^Sign-ups open (on 26 December|very soon)$/ })).getAttribute('href')).toBe('/join/2027');
    } finally { window.history.replaceState(null, '', '/'); }
  });

  it('M-68: a page that needs signing in says so; the sign-in page itself says welcome back', async () => {
    const { unmount } = renderApp('/goals/year', { auth: signedOut });
    expect(await screen.findByText(/^Sign in to continue\./)).toBeTruthy();
    unmount();
    window.sessionStorage.clear();
    renderApp('/signin', { auth: signedOut });
    expect(await screen.findByText(/^Welcome back\./)).toBeTruthy();
    expect(spaces.inviteStatus).not.toHaveBeenCalled();
  });

  describe('MOVED-HERE: sent on from an old address on the main address', () => {
    const MOVED = /^WMT has moved here\. Use the same email as before\. There’s no password now: use Google, or get your 8.digit code by email\.$/;
    afterEach(() => window.sessionStorage.clear());

    it('sign-in says WMT has moved, the same email, and no password', async () => {
      window.sessionStorage.setItem('wmt.moved_here', '1');
      renderApp('/signin', { auth: signedOut });
      expect(await screen.findByText(MOVED)).toBeTruthy();
      expect(screen.queryByText(/^Welcome back\./)).toBeNull();
    });

    it('opened by herself, sign-in is as it is', async () => {
      renderApp('/signin', { auth: signedOut });
      expect(await screen.findByText(/^Welcome back\./)).toBeTruthy();
      expect(screen.queryByText(MOVED)).toBeNull();
    });

    it('still says it after a wrong email, back from the code screen', async () => {
      const user = userEvent.setup();
      window.sessionStorage.setItem('wmt.moved_here', '1');
      renderApp('/signin', { auth: signedOut });
      await screen.findByText(MOVED);
      await user.type(screen.getByLabelText('Email'), 'amina@exmaple.test');
      await user.click(screen.getByRole('button', { name: 'Send me a code' }));
      await user.click(await screen.findByRole('link', { name: 'Use a different email' }));
      expect(await screen.findByText(MOVED)).toBeTruthy();
    });

    it('Join says nothing about it', async () => {
      window.sessionStorage.setItem('wmt.moved_here', '1');
      renderApp('/join/2027', { auth: signedOut });
      expect(await screen.findByRole('heading', { level: 1 })).toBeTruthy();
      expect(screen.queryByText(/WMT has moved here/)).toBeNull();
    });
  });

  it('a mistyped email can be corrected from the code screen', async () => {
    const user = userEvent.setup();
    window.sessionStorage.setItem('wmt.signin.email', 'amnia@example.test');
    renderApp('/signin/code', { auth: signedOut });
    await user.click(await screen.findByRole('link', { name: 'Use a different email' }));
    expect(((await screen.findByLabelText('Email')) as HTMLInputElement).value).toBe('amnia@example.test');
  });
});

describe('join by invite link (F-06)', () => {
  it('sends a signed-out visitor to sign in and comes back to the invite', async () => {
    renderApp('/invite/abc123', { auth: signedOut });
    expect(await screen.findByRole('heading', { name: 'As salaamu alaykum' })).toBeTruthy();
    expect(peekNext()).toBe('/invite/abc123');
  });

  it('joins the Space and lands on Today', async () => {
    vi.mocked(spaces.joinSpace).mockResolvedValue(TEST_SPACE.id);
    const { router } = renderApp('/invite/abc123', { spaces: [TEST_SPACE] });
    expect(await screen.findByRole('heading', { level: 1, name: 'Today' })).toBeTruthy();
    expect(spaces.joinSpace).toHaveBeenCalledTimes(1);
    expect(spaces.joinSpace).toHaveBeenCalledWith('abc123');
    expect(router.state.location.pathname).toBe('/today');
    expect(window.localStorage.getItem('wmt.space')).toBe(TEST_SPACE.id);
  });

  it('explains an expired invite', async () => {
    vi.mocked(spaces.joinSpace).mockRejectedValue(new spaces.JoinError('invite_expired'));
    renderApp('/invite/old', { spaces: [] });
    expect(await screen.findByRole('heading', { name: "This invite link didn't work" })).toBeTruthy();
    expect(screen.getByText(/This invite has expired/)).toBeTruthy();
  });
});

describe('invite errors: server or connection', () => {
  it('does not blame the connection for a server error', async () => {
    vi.mocked(spaces.joinSpace).mockRejectedValue(new spaces.JoinError('unknown'));
    renderApp('/invite/abc', { spaces: [] });
    expect(await screen.findByText(/Something went wrong on our side/)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/connection|internet/i);
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('says so when the request never left the phone', async () => {
    vi.mocked(spaces.joinSpace).mockRejectedValue(new spaces.JoinError('network'));
    renderApp('/invite/abc', { spaces: [] });
    expect(await screen.findByText(/No connection/)).toBeTruthy();
  });

  it('reads supabase-js fetch failures as network failures, and HTTP errors as server errors', () => {
    expect(spaces.isNetworkFailure(0, 'TypeError: Failed to fetch')).toBe(true);
    expect(spaces.isNetworkFailure(0, 'TypeError: Load failed')).toBe(true);
    expect(spaces.isNetworkFailure(500, 'internal error')).toBe(false);
    expect(spaces.isNetworkFailure(400, 'some database error')).toBe(false);
  });
});

describe('where to go after sign-in', () => {
  it('only accepts paths on this site', () => {
    expect(safePath('/invite/abc')).toBe('/invite/abc');
    expect(safePath('//evil.example')).toBeNull();
    expect(safePath('https://evil.example')).toBeNull();
    expect(safePath('/signin')).toBeNull();
  });
});

describe('SESS-01: signed in until they sign out', () => {
  it('keeps the session in localStorage, or in sessionStorage on a shared phone', () => {
    setStaySignedIn(true);
    authStorage.setItem('wmt-auth', 'session-a');
    expect(window.localStorage.getItem('wmt-auth')).toBe('session-a');
    expect(window.sessionStorage.getItem('wmt-auth')).toBeNull();

    setStaySignedIn(false);
    authStorage.setItem('wmt-auth', 'session-b');
    expect(window.sessionStorage.getItem('wmt-auth')).toBe('session-b');
    expect(window.localStorage.getItem('wmt-auth')).toBeNull();
    expect(authStorage.getItem('wmt-auth')).toBe('session-b');
  });

  it('keeps a sign-in from before this change, even past its old 60 days', () => {
    window.localStorage.setItem('wmt.remember_until', String(Date.now() - 86_400_000));
    window.localStorage.setItem('wmt-auth', JSON.stringify({ refresh_token: 'r1' }));
    honourOldChoice('wmt-auth');
    expect(hasSavedSession('wmt-auth')).toBe(true);
    authStorage.setItem('wmt-auth', JSON.stringify({ refresh_token: 'r2' }));
    expect(window.localStorage.getItem('wmt-auth')).toContain('r2');
  });

  it('does not start keeping a sign-in the member asked it not to keep, before this change', () => {
    window.sessionStorage.setItem('wmt-auth', JSON.stringify({ refresh_token: 'r1' }));
    honourOldChoice('wmt-auth');
    authStorage.setItem('wmt-auth', JSON.stringify({ refresh_token: 'r2' }));
    expect(window.localStorage.getItem('wmt-auth')).toBeNull();
    expect(window.sessionStorage.getItem('wmt-auth')).toContain('r2');
  });

  it('shows Reconnecting, not sign in, while a saved sign-in waits for a connection', async () => {
    renderApp('/goals', { auth: { status: 'reconnecting', user: null } });
    expect(await screen.findByRole('heading', { level: 1, name: 'Reconnecting…' })).toBeTruthy();
    expect(screen.getByText(/You're still signed in/)).toBeTruthy();
    expect(screen.queryByLabelText('Email')).toBeNull();
  });

  it('gives the same way out on the page Google comes back to', async () => {
    renderApp('/auth/callback', { auth: { status: 'reconnecting', user: null } });
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
  });

  it('Reconnecting asks again every 10 seconds while in view: the first answer lost, the second one opens it', async () => {
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
    const wmt = vi.fn(async () => new Response(''));
    vi.stubGlobal('fetch', wmt);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const view = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    window.sessionStorage.clear();
    try {
      renderApp('/goals', { auth: { status: 'reconnecting', user: null } });
      await screen.findByRole('heading', { level: 1, name: 'Reconnecting…' });
      await vi.advanceTimersByTimeAsync(25_000);
      expect(wmt).not.toHaveBeenCalled();
      view.mockReturnValue('visible');
      wmt.mockRejectedValueOnce(new TypeError('Failed to fetch'));
      window.dispatchEvent(new Event('online'));
      await vi.advanceTimersByTimeAsync(2000);
      expect(wmt).toHaveBeenCalledTimes(1);
      expect(reload).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(10_000);
      expect(reload).toHaveBeenCalledTimes(1);
      // Back on this screen, as when the sign-in service is still down: not again within the minute, and then again.
      await vi.advanceTimersByTimeAsync(40_000);
      expect(reload).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(30_000);
      expect(reload).toHaveBeenCalledTimes(2);
    } finally { window.sessionStorage.clear(); vi.useRealTimers(); view.mockRestore(); vi.unstubAllGlobals(); }
  });

  // M-01: opened with no connection, the app stayed a blank page.
  it('opened with no connection, says so within a second, and goes on by itself without a reload', async () => {
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
    authStorage.setItem('wmt-auth', JSON.stringify({ access_token: 'a', refresh_token: 'r', expires_at: 1, user: { id: TEST_USER.id } }));
    const offline = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    onlineManager.setOnline(false);
    try {
      const view = renderApp('/goals', { spaces: null });
      expect(await screen.findByRole('heading', { level: 1, name: 'Reconnecting…' }, { timeout: 2500 })).toBeTruthy();
      offline.mockReturnValue(true);
      act(() => { window.dispatchEvent(new Event('online')); });
      await new Promise((later) => setTimeout(later, 1700));
      expect(reload).not.toHaveBeenCalled();
      act(() => { view.queryClient.setQueryData(spaces.mySpacesKey(TEST_USER.id), [TEST_SPACE]); });
      expect(await screen.findByRole('navigation', { name: 'Main' }, { timeout: 4000 })).toBeTruthy();
    } finally { onlineManager.setOnline(true); vi.unstubAllGlobals(); }
  });

  it('tries again once a connection has held, not each time it flickers', async () => {
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
    const wmt = vi.fn(async () => new Response(''));
    vi.stubGlobal('fetch', wmt);
    renderApp('/goals', { auth: { status: 'reconnecting', user: null } });
    await screen.findByRole('heading', { level: 1, name: 'Reconnecting…' });
    // Her own tap with no line stays here and says so, instead of ending on the browser's error page.
    wmt.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect((await screen.findByRole('alert')).textContent).toBe('No connection. Check your internet and try again.');
    expect(reload).not.toHaveBeenCalled();
    vi.useFakeTimers();
    try {
      for (let i = 0; i < 3; i += 1) { window.dispatchEvent(new Event('online')); vi.advanceTimersByTime(500); window.dispatchEvent(new Event('offline')); vi.advanceTimersByTime(5000); }
      expect(reload).not.toHaveBeenCalled();
      window.dispatchEvent(new Event('online'));
      await vi.advanceTimersByTimeAsync(2000);
      expect(reload).toHaveBeenCalledTimes(1);
    } finally { vi.useRealTimers(); vi.unstubAllGlobals(); }
  });
});

describe('the sign-in callback says which sign-in failed (#27 item 7)', () => {
  it('tells Google, an email link and an expired link apart', async () => {
    const { callbackFailure } = await import('../../lib/auth');
    window.sessionStorage.setItem('wmt.google-sign-in-started', String(Date.now()));
    expect(callbackFailure('?error=server_error&error_code=unexpected_failure&error_description=Unable+to+exchange+external+code', ''))
      .toMatchObject({ method: 'google', title: 'Google sign-in isn’t working right now' });
    expect(callbackFailure('?error=access_denied&error_description=User+cancelled', '')).toMatchObject({ method: 'google' });
    window.sessionStorage.removeItem('wmt.google-sign-in-started');
    expect(callbackFailure('', '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired'))
      .toMatchObject({ method: 'email', title: 'That sign-in link has expired' });
    expect(callbackFailure('?error=invalid_request&error_description=code+challenge+does+not+match', ''))
      .toMatchObject({ method: 'email', title: 'That email link didn’t sign you in' });
  });
});
