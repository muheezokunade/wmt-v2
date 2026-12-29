import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as auth from '../../lib/auth';
import * as monitoring from '../../lib/monitoring';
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
  window.localStorage.clear();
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
    await waitFor(() => expect(window.sessionStorage.getItem('wmt.join-email')).toBeNull());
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

  // NEWEST-CODE: each new code stops the one before it. When email is slow, the first arrives after the second was asked for,
  // and "send a new code" would stop the second as well.
  it('after a second code: says the last one has stopped, and points to the newest email, not to another new code', async () => {
    const user = userEvent.setup();
    vi.mocked(auth.verifyCode).mockRejectedValue(failure('bad-code', 'Token has expired or is invalid'));
    codeScreenAfter(1);
    await user.click(await screen.findByRole('button', { name: 'Send it again' }));
    expect(await screen.findByText('A new code is on its way. Use that one: the last code has stopped working.')).toBeTruthy();
    await user.type(screen.getByLabelText('8-digit code'), '12345678');
    expect((await screen.findByRole('alert')).textContent).toBe(
      'That code doesn’t work. Only the code in the newest email does, and it can take a few minutes to arrive.',
    );
  });

  it('with only one code sent, a refused one is wrong or has expired, as before', async () => {
    const user = userEvent.setup();
    vi.mocked(auth.verifyCode).mockRejectedValue(failure('bad-code', 'Token has expired or is invalid'));
    codeScreenAfter(1);
    await user.type(await screen.findByLabelText('8-digit code'), '12345678');
    expect((await screen.findByRole('alert')).textContent).toBe('That code is wrong or has expired. Check the email, or send a new code.');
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

describe('EMAIL-LIMIT: the day\'s sign-in emails have run out', () => {
  const REFUSED = 'We can’t send codes by email right now, so no code is on its way. Continue with Google: it needs no code. No Google account? Try your email again tomorrow.';

  it('says no code was sent, points to Google, rests the email button and tells Muheez without the address', async () => {
    const report = vi.spyOn(monitoring, 'reportError').mockImplementation(() => {});
    const user = userEvent.setup();
    vi.mocked(auth.sendCode).mockRejectedValue(failure('email-refused', 'Error sending confirmation email'));
    renderApp('/signin', { auth: signedOut });
    await user.type(await screen.findByLabelText('Email'), 'amina@example.test');
    await user.click(screen.getByRole('button', { name: 'Send me a code' }));
    expect((await screen.findByRole('alert')).textContent).toBe(REFUSED);
    expect((screen.getByRole('button', { name: 'Send me a code' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Continue with Google' }) as HTMLButtonElement).disabled).toBe(false);
    expect(report).toHaveBeenCalledTimes(1);
    expect(JSON.stringify([String(report.mock.calls[0]![0]), report.mock.calls[0]!.slice(1)])).not.toContain('amina');
  });

  it('lets a different address try once, since the first may have been a typo; refused twice, email rests for everyone', async () => {
    vi.spyOn(monitoring, 'reportError').mockImplementation(() => {});
    const user = userEvent.setup();
    vi.mocked(auth.sendCode).mockReset().mockRejectedValue(failure('email-refused', 'Error sending confirmation email'));
    renderApp('/signin', { auth: signedOut });
    const field = await screen.findByLabelText('Email');
    const button = () => screen.getByRole('button', { name: 'Send me a code' }) as HTMLButtonElement;
    const type = async (address: string) => { await user.clear(field); await user.type(field, address); };
    await type('amina@example.tset');
    await user.click(button());
    expect((await screen.findByRole('alert')).textContent).toBe(REFUSED);
    await type('amina@example.test');
    expect(button().disabled).toBe(false);
    expect(screen.queryByRole('alert')).toBeNull();
    await type('Amina@example.tset');
    expect(button().disabled).toBe(true);
    await type('amina@example.test');
    await user.click(button());
    expect((await screen.findByRole('alert')).textContent).toBe(REFUSED);
    await type('bilal@example.test');
    expect(button().disabled).toBe(true);
    expect(auth.sendCode).toHaveBeenCalledTimes(2);
  });

  it('still says so after the page is opened again, and lets the email be tried once the rest is over', async () => {
    const rests = (until: number) => window.sessionStorage.setItem('wmt.signin.email_rest', JSON.stringify({ until, address: null }));
    rests(Date.now() + 60_000);
    const { unmount } = renderApp('/signin', { auth: signedOut });
    expect((await screen.findByRole('alert')).textContent).toBe(REFUSED);
    unmount();
    rests(Date.now() - 1);
    renderApp('/signin', { auth: signedOut });
    expect(((await screen.findByRole('button', { name: 'Send me a code' })) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('puts Google on the code screen when no new code can go, and a code already here still works', async () => {
    vi.spyOn(monitoring, 'reportError').mockImplementation(() => {});
    const user = userEvent.setup();
    codeScreenAfter(1);
    expect(screen.queryByRole('button', { name: 'Continue with Google' })).toBeNull();
    vi.mocked(auth.sendCode).mockRejectedValue(failure('email-refused', 'Error sending magic link email'));
    await user.click(await screen.findByRole('button', { name: 'Send it again' }));
    expect((await screen.findByRole('alert')).textContent).toBe(REFUSED);
    expect((screen.getByRole('button', { name: 'Send it again' }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Continue with Google' }));
    expect(auth.signInWithGoogle).toHaveBeenCalled();
    vi.mocked(auth.verifyCode).mockResolvedValue();
    await user.type(screen.getByLabelText('8-digit code'), '12345678');
    expect(auth.verifyCode).toHaveBeenCalledWith('amina@example.test', '12345678', true);
  });
});

// GOOGLE-FIRST (Muheez, 29 Dec): 150 people in 15 minutes. A code that fails or is late says so, with Google beside it.
describe('GOOGLE-FIRST: a code that fails or is late', () => {
  const googleHere = () => screen.queryByRole('button', { name: 'Continue with Google' });
  const LATE = 'Code not here yet? It can take a few minutes, and it may be in Spam.';
  const sentAgo = (seconds: number) => {
    window.sessionStorage.setItem('wmt.signin.email', 'amina@gmail.com');
    window.sessionStorage.setItem('wmt.signin.sent_at', String(Date.now() - seconds * 1000));
    window.sessionStorage.setItem('wmt.signin.sends', '1');
    renderApp('/signin/code', { auth: signedOut });
  };

  it('a code just sent: neither the message nor the button', async () => {
    sentAgo(5);
    expect(await screen.findByLabelText('8-digit code')).toBeTruthy();
    expect(screen.queryByText(LATE)).toBeNull();
    expect(googleHere()).toBeNull();
  });

  it('a minute later: says where to look and offers Google, opened on the same address', async () => {
    const user = userEvent.setup();
    sentAgo(61);
    expect(await screen.findByText(LATE)).toBeTruthy();
    expect(screen.getByText('Or use the Google account with this same email. It needs no code.')).toBeTruthy();
    await user.click(googleHere()!);
    expect(auth.signInWithGoogle).toHaveBeenCalledWith('amina@gmail.com');
  });

  it.each([['bad-code', 'Token has expired or is invalid'], ['rate-limited', 'too many requests'], ['network', 'Failed to fetch'], ['unknown', 'Bad Gateway']])(
    'a code that fails (%s): the message, and Google', async (kind, message) => {
      const user = userEvent.setup();
      vi.mocked(auth.verifyCode).mockRejectedValue(failure(kind, message));
      sentAgo(5);
      await user.type(await screen.findByLabelText('8-digit code'), '12345678');
      expect((await screen.findByRole('alert')).textContent).toBeTruthy();
      expect(googleHere()).toBeTruthy();
      expect(screen.queryByText(LATE)).toBeNull();
    });

  it('a new code that can\'t be sent: the message, and Google', async () => {
    const user = userEvent.setup();
    vi.mocked(auth.sendCode).mockRejectedValue(failure('unknown', 'Gateway Timeout'));
    sentAgo(61);
    await user.click(await screen.findByRole('button', { name: 'Send it again' }));
    expect((await screen.findByRole('alert')).textContent).toBe(SEND_FAILED);
    expect(googleHere()).toBeTruthy();
  });
});
