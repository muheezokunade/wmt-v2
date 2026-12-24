import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as auth from '../../lib/auth';
import { renderApp } from '../../test/renderApp';

// F-06 (#259): WMT sends sign-in codes through a small shared email allowance, so the screens have to
// say which limit was hit, point to Google when email can't go, and space out resends.
vi.mock('../../lib/auth', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/auth')>();
  return { ...real, sendCode: vi.fn(), verifyCode: vi.fn(), signInWithGoogle: vi.fn(), signOut: vi.fn() };
});

const SEND_FAILED = 'We couldn’t confirm a code was sent. Check your email, continue with Google, or try again in a minute.';
const signedOut: auth.AuthState = { status: 'signed-out', user: null };
const failure = (kind: string, message: string, retryAfter?: number) =>
  Object.assign(new auth.SignInError(kind as auth.AuthFailure, message), retryAfter ? { retryAfter } : {});

function codeScreenAfter(sends: number) {
  window.sessionStorage.setItem('wmt.signin.email', 'amina@example.test');
  window.sessionStorage.setItem('wmt.signin.sent_at', '1');
  window.sessionStorage.setItem('wmt.signin.sends', String(sends));
  renderApp('/signin/code', { auth: signedOut });
}

beforeEach(() => {
  window.sessionStorage.clear();
  vi.mocked(auth.sendCode).mockResolvedValue();
});
afterEach(() => vi.clearAllMocks());

describe('sign-in email (F-06)', () => {
  it('puts Continue with Google first, as the main way in', async () => {
    renderApp('/signin', { auth: signedOut });
    const google = await screen.findByRole('button', { name: 'Continue with Google' });
    const email = screen.getByLabelText('Email');
    expect(google.compareDocumentPosition(email) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Send me a code' })).toBeTruthy();
  });

  it('#750 UX pass: straight from "Open the app" on the Join page, the Email box has the email she saved her place with', async () => {
    window.localStorage.setItem('wmt.join-intent', JSON.stringify({ season: '2027', at: Date.now() }));
    window.sessionStorage.setItem('wmt.join-email', 'amina@example.test');
    renderApp('/signin', { auth: signedOut });
    expect(((await screen.findByLabelText('Email')) as HTMLInputElement).value).toBe('amina@example.test');
    // Read once: it isn't kept for a later sign-in.
    expect(window.sessionStorage.getItem('wmt.join-email')).toBeNull();
    window.localStorage.clear();
  });

  it('#750 UX pass: without the wish to join, a kept email isn\'t filled in', async () => {
    window.sessionStorage.setItem('wmt.join-email', 'amina@example.test');
    renderApp('/signin', { auth: signedOut });
    expect(((await screen.findByLabelText('Email')) as HTMLInputElement).value).toBe('');
  });

  it('says plainly when sign-in emails have run out, and points to Google', async () => {
    const user = userEvent.setup();
    vi.mocked(auth.sendCode).mockRejectedValue(failure('email-capacity', 'email rate limit exceeded'));
    renderApp('/signin', { auth: signedOut });
    await user.type(await screen.findByLabelText('Email'), 'amina@example.test');
    await user.click(screen.getByRole('button', { name: 'Send me a code' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'We can’t send sign-in emails right now. Continue with Google, or try again in an hour.',
    );
  });

  it('gives the exact wait when one address asks again too soon, and holds the resend button that long', async () => {
    const user = userEvent.setup();
    vi.mocked(auth.sendCode).mockRejectedValue(failure('wait', 'you can only request this after 37 seconds', 37));
    codeScreenAfter(1);
    await user.click(await screen.findByRole('button', { name: 'Send it again' }));
    expect((await screen.findByRole('alert')).textContent).toBe('A code was sent moments ago. You can ask again in 37 seconds.');
    expect((screen.getByRole('button', { name: 'Send it again' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/in 0:3[67]/)).toBeTruthy();
  });

  it('waits longer before each resend: 1 minute, then 2, then 5', async () => {
    const user = userEvent.setup();
    codeScreenAfter(1);
    await user.click(await screen.findByRole('button', { name: 'Send it again' }));
    expect(await screen.findByText(/in 2:00/)).toBeTruthy();
    expect(window.sessionStorage.getItem('wmt.signin.sends')).toBe('2');
  });

  it('keeps the longest wait from the third resend on', async () => {
    const user = userEvent.setup();
    codeScreenAfter(3);
    await user.click(await screen.findByRole('button', { name: 'Send it again' }));
    expect(await screen.findByText(/in 5:00/)).toBeTruthy();
  });

  it('F-06: after a 504, asking again and hearing "wait" goes to the code screen, since a code was sent', async () => {
    const user = userEvent.setup();
    vi.mocked(auth.sendCode)
      .mockRejectedValueOnce(failure('unknown', 'Gateway Timeout'))
      .mockRejectedValueOnce(failure('wait', 'you can only request this after 52 seconds', 52));
    renderApp('/signin', { auth: signedOut });
    await user.type(await screen.findByLabelText('Email'), 'amina@example.test');
    await user.click(screen.getByRole('button', { name: 'Send me a code' }));
    await screen.findByRole('alert');
    await user.click(screen.getByRole('button', { name: 'Send me a code' }));
    const resend = (await screen.findByRole('button', { name: 'Send it again' })) as HTMLButtonElement;
    expect(window.sessionStorage.getItem('wmt.signin.email')).toBe('amina@example.test');
    expect(resend.disabled).toBe(true);
    expect(screen.getByText(/in 0:5[12]/)).toBeTruthy();
  });
  it('F-06: when too many codes were asked for, offers Google or a short wait', async () => {
    const user = userEvent.setup();
    vi.mocked(auth.sendCode).mockRejectedValue(failure('rate-limited', 'too many requests'));
    renderApp('/signin', { auth: signedOut });
    await user.type(await screen.findByLabelText('Email'), 'amina@example.test');
    await user.click(screen.getByRole('button', { name: 'Send me a code' }));
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Too many codes asked for. Continue with Google, or wait a minute and try again.',
    );
  });

  it('F-06: when the server fails while sending a code, says to check email, use Google or wait', async () => {
    const user = userEvent.setup();
    vi.mocked(auth.sendCode).mockRejectedValue(failure('unknown', 'Gateway Timeout'));
    renderApp('/signin', { auth: signedOut });
    await user.type(await screen.findByLabelText('Email'), 'amina@example.test');
    await user.click(screen.getByRole('button', { name: 'Send me a code' }));
    expect((await screen.findByRole('alert')).textContent).toBe(SEND_FAILED);
  });

  it('F-06: says the same when "Send it again" hits a server failure', async () => {
    const user = userEvent.setup();
    vi.mocked(auth.sendCode).mockRejectedValue(failure('unknown', 'Gateway Timeout'));
    codeScreenAfter(1);
    await user.click(await screen.findByRole('button', { name: 'Send it again' }));
    expect((await screen.findByRole('alert')).textContent).toBe(SEND_FAILED);
  });
});
