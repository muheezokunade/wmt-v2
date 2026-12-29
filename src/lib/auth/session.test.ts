import { afterEach, describe, expect, it, vi } from 'vitest';
import { SignInError, sendCode, signInWithGoogle } from './session';

// F-06 (#259): the sign-in email is the one thing WMT sends through a small shared allowance (Supabase
// Auth's hourly budget and Resend Free's daily one). These checks are about telling its failures apart
// and not spending the allowance on retries that can't help.
const signInWithOtp = vi.fn();
const signInWithOAuth = vi.hoisted(() => vi.fn<(asked: { provider: string; options: { redirectTo: string; queryParams?: Record<string, string> } }) => Promise<{ error: null }>>(async () => ({ error: null })));
vi.mock('../supabase', () => ({ supabase: () => ({ auth: { signInWithOtp, signInWithOAuth } }) }));

const authError = (status: number, code: string, message: string) =>
  Object.assign(new Error(message), { name: 'AuthApiError', status, code });
const fetchError = () => Object.assign(new Error('Failed to fetch'), { name: 'AuthRetryableFetchError', status: 0 });
// supabase-js also raises AuthRetryableFetchError for a 502, 503 or 504 from the gateway.
const gatewayError = (status: number) => Object.assign(new Error('Gateway Timeout'), { name: 'AuthRetryableFetchError', status });

afterEach(() => {
  vi.useRealTimers();
  signInWithOtp.mockReset();
});

async function failure(promise: Promise<unknown>): Promise<SignInError> {
  try {
    await promise;
  } catch (error) {
    return error as SignInError;
  }
  throw new Error('expected a failure');
}

describe('sign-in email failures (F-06)', () => {
  it('EMAIL-LIMIT: a server that answers with an error is never called "no connection"', async () => {
    for (const status of [502, 503, 504]) {
      signInWithOtp.mockResolvedValue({ error: gatewayError(status) });
      expect((await failure(sendCode('amina@example.test'))).kind).toBe('unknown');
    }
    // As supabase-js 2.119 really raises Auth's 500: the retryable kind, with Auth's words.
    signInWithOtp.mockResolvedValue({ error: Object.assign(gatewayError(500), { message: 'Error sending confirmation email' }) });
    expect((await failure(sendCode('amina@example.test'))).kind).toBe('email-refused');
  });

  it('EMAIL-LIMIT: knows when the mail service refused, so no code was sent (Auth v2.200.0\'s own words)', async () => {
    for (const words of ['Error sending confirmation email', 'Error sending magic link email']) {
      signInWithOtp.mockResolvedValue({ error: authError(500, 'unexpected_failure', words) });
      expect((await failure(sendCode('amina@example.test'))).kind).toBe('email-refused');
    }
    signInWithOtp.mockResolvedValue({ error: authError(500, 'unexpected_failure', 'Database error saving new user') });
    expect((await failure(sendCode('amina@example.test'))).kind).toBe('unknown');
  });

  it('tells the shared email allowance running out apart from a too-soon resend', async () => {
    signInWithOtp.mockResolvedValue({ error: authError(429, 'over_email_send_rate_limit', 'email rate limit exceeded') });
    const capacity = await failure(sendCode('amina@example.test'));
    expect(capacity.kind).toBe('email-capacity');

    signInWithOtp.mockResolvedValue({
      error: authError(429, 'over_email_send_rate_limit', 'For security purposes, you can only request this after 37 seconds.'),
    });
    const tooSoon = await failure(sendCode('amina@example.test'));
    expect(tooSoon.kind).toBe('wait');
    expect(tooSoon.retryAfter).toBe(37);
  });

  it('calls a limit on this connection what it is', async () => {
    signInWithOtp.mockResolvedValue({ error: authError(429, 'over_request_rate_limit', 'Request rate limit reached') });
    expect((await failure(sendCode('amina@example.test'))).kind).toBe('rate-limited');
  });

  it('tries again by itself after a dropped connection, with a growing pause', async () => {
    vi.useFakeTimers();
    signInWithOtp
      .mockResolvedValueOnce({ error: fetchError() })
      .mockResolvedValueOnce({ error: fetchError() })
      .mockResolvedValueOnce({ error: null });
    const sent = sendCode('amina@example.test');
    await vi.advanceTimersByTimeAsync(999);
    expect(signInWithOtp).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(signInWithOtp).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(3000);
    await expect(sent).resolves.toBeUndefined();
    expect(signInWithOtp).toHaveBeenCalledTimes(3);
  });

  it('gives up after three tries, and never retries a limit (that would spend the allowance)', async () => {
    vi.useFakeTimers();
    signInWithOtp.mockResolvedValue({ error: fetchError() });
    const sent = failure(sendCode('amina@example.test'));
    await vi.advanceTimersByTimeAsync(10_000);
    expect((await sent).kind).toBe('network');
    expect(signInWithOtp).toHaveBeenCalledTimes(3);

    signInWithOtp.mockReset();
    signInWithOtp.mockResolvedValue({ error: authError(429, 'over_email_send_rate_limit', 'email rate limit exceeded') });
    await failure(sendCode('amina@example.test'));
    expect(signInWithOtp).toHaveBeenCalledTimes(1);
  });

  it('F-06: never retries a reply from the server, which may already have sent the email', async () => {
    vi.useFakeTimers();
    for (const error of [gatewayError(504), gatewayError(502), gatewayError(503), authError(500, 'unexpected_failure', 'Internal')]) {
      signInWithOtp.mockReset();
      signInWithOtp
        .mockResolvedValueOnce({ error })
        .mockResolvedValueOnce({ error: authError(429, 'over_email_send_rate_limit', 'you can only request this after 52 seconds') });
      const sent = failure(sendCode('amina@example.test'));
      await vi.advanceTimersByTimeAsync(5000);
      expect((await sent).kind).not.toBe('wait');
      expect(signInWithOtp).toHaveBeenCalledTimes(1);
    }
  });
});

describe('GOOGLE-FIRST: which Google account opens', () => {
  it('a Gmail address opens on that account; any other shows the account list; none leaves it to Google', async () => {
    const asked = async (email?: string) => {
      await signInWithGoogle(email);
      return signInWithOAuth.mock.lastCall![0].options;
    };
    expect((await asked('amina@gmail.com')).queryParams).toEqual({ login_hint: 'amina@gmail.com' });
    for (const other of ['amina@yahoo.com', 'amina@gmail.com.example.test']) expect((await asked(other)).queryParams).toEqual({ prompt: 'select_account' });
    expect(await asked()).not.toHaveProperty('queryParams');
    expect((await asked('amina@gmail.com')).redirectTo).toBe(`${window.location.origin}/auth/callback`);
  });
});
