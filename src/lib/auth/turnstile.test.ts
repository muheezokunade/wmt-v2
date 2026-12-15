import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SignInError, sendCode } from './session';
import { sendCodeMessage } from '../../routes/auth/signInMessages';

// F-11 (Muheez, 13 Dec): Cloudflare Turnstile in front of "send me a code". Supabase Auth refuses a
// code request without a valid token once captcha is on, so the app must send a fresh token with each
// request, and must send none in builds with no site key (local, CI, and before the key is added).
const signInWithOtp = vi.fn();
vi.mock('../supabase', () => ({ supabase: () => ({ auth: { signInWithOtp } }) }));

type RenderOptions = { sitekey: string; callback: (t: string) => void; 'error-callback': () => void };
const render = vi.fn<(el: HTMLElement, o: RenderOptions) => string>();
const remove = vi.fn();

beforeEach(() => {
  window.turnstile = { render: render as never, remove };
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  signInWithOtp.mockReset();
  render.mockReset();
  remove.mockReset();
  delete window.turnstile;
});

/** Cloudflare answers each check with the next token in the list. */
function tokens(...list: string[]) {
  let n = 0;
  render.mockImplementation((_el, o) => {
    const token = list[n] ?? '';
    n += 1;
    queueMicrotask(() => o.callback(token));
    return `w${n}`;
  });
}

describe('F-11 Turnstile on the code request', () => {
  it('F-11: sends a Turnstile token with the code request when the build has a site key', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '1x00000000000000000000AA');
    tokens('tok-1');
    signInWithOtp.mockResolvedValue({ error: null });
    await sendCode('member@example.test');
    expect(render.mock.calls[0]?.[1].sitekey).toBe('1x00000000000000000000AA');
    expect(signInWithOtp).toHaveBeenCalledWith({
      email: 'member@example.test',
      options: { shouldCreateUser: true, captchaToken: 'tok-1' },
    });
    expect(remove).toHaveBeenCalledWith('w1');
    expect(document.querySelector('[data-turnstile-slot]')).toBeNull();
  });

  it('F-11: a retry after a dropped connection uses a fresh token (tokens are one-use)', async () => {
    vi.useFakeTimers();
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '1x00000000000000000000AA');
    tokens('tok-1', 'tok-2');
    signInWithOtp
      .mockResolvedValueOnce({ error: Object.assign(new Error('Failed to fetch'), { name: 'AuthRetryableFetchError', status: 0 }) })
      .mockResolvedValueOnce({ error: null });
    const sent = sendCode('member@example.test');
    await vi.runAllTimersAsync();
    await sent;
    expect(signInWithOtp.mock.calls.map((c) => c[0].options.captchaToken)).toEqual(['tok-1', 'tok-2']);
  });

  it('F-11: with no site key, no token is asked for and nothing loads from Cloudflare', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '');
    signInWithOtp.mockResolvedValue({ error: null });
    await sendCode('member@example.test');
    expect(render).not.toHaveBeenCalled();
    expect(signInWithOtp).toHaveBeenCalledWith({ email: 'member@example.test', options: { shouldCreateUser: true } });
  });

  it('F-11: a failed check asks Supabase for no code and says so plainly', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '1x00000000000000000000AA');
    render.mockImplementation((_el, o) => {
      queueMicrotask(() => o['error-callback']());
      return 'w1';
    });
    const error = await sendCode('member@example.test').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SignInError);
    expect((error as SignInError).kind).toBe('captcha');
    expect(signInWithOtp).not.toHaveBeenCalled();
    expect(sendCodeMessage(error)).toMatch(/Google/);
  });

  it("F-11: Supabase's captcha refusal is a captcha failure, not 'something went wrong'", async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '');
    signInWithOtp.mockResolvedValue({
      error: Object.assign(new Error('captcha protection: request disallowed (no captcha response)'), {
        name: 'AuthApiError', status: 400, code: 'captcha_failed',
      }),
    });
    const error = (await sendCode('member@example.test').catch((e: unknown) => e)) as SignInError;
    expect(error.kind).toBe('captcha');
    expect(signInWithOtp).toHaveBeenCalledTimes(1);
  });
});
