import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sendCode } from './session';
import { FRESH_MS, prepareCaptcha } from './turnstile';

// P1 (Muheez's phones, 15 Dec): "Send me a code" was slow because Turnstile loaded and checked only
// after the tap. The sign-in screen now prepares the token when it opens. Kept apart from
// turnstile.test.ts, whose F-11 before-job runs it on the app from before turnstile.ts existed.
const signInWithOtp = vi.fn();
vi.mock('../supabase', () => ({ supabase: () => ({ auth: { signInWithOtp } }) }));

type RenderOptions = { sitekey: string; callback: (t: string) => void; 'error-callback': () => void };
const render = vi.fn<(el: HTMLElement, o: RenderOptions) => string>();
const remove = vi.fn();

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

describe('P1 (15 Dec): the Turnstile token is ready before the tap', () => {
  const reset = vi.fn();
  beforeEach(() => {
    window.turnstile = { render: render as never, remove, reset };
  });
  afterEach(() => reset.mockReset());

  it('P1: the sign-in screen starts the check; the tap sends at once with that token, with no second check', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '1x00000000000000000000AA');
    tokens('tok-ready');
    signInWithOtp.mockResolvedValue({ error: null });
    const leave = prepareCaptcha();
    await new Promise((r) => setTimeout(r, 0));
    expect(render).toHaveBeenCalledTimes(1);
    await sendCode('member@example.test');
    expect(render).toHaveBeenCalledTimes(1);
    expect(signInWithOtp).toHaveBeenCalledWith({
      email: 'member@example.test',
      options: { shouldCreateUser: true, captchaToken: 'tok-ready' },
    });
    expect(reset).toHaveBeenCalledWith('w1'); // a fresh token for a resend (tokens are one-use)
    leave();
    expect(remove).toHaveBeenCalledWith('w1');
    expect(document.querySelector('[data-turnstile-slot]')).toBeNull();
  });

  it('P1: a tap before the check has finished waits for it, instead of starting another', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '1x00000000000000000000AA');
    let answer: ((t: string) => void) | undefined;
    render.mockImplementation((_el, o) => {
      answer = o.callback;
      return 'w1';
    });
    signInWithOtp.mockResolvedValue({ error: null });
    const leave = prepareCaptcha();
    await new Promise((r) => setTimeout(r, 0));
    const sent = sendCode('member@example.test');
    await new Promise((r) => setTimeout(r, 0));
    expect(signInWithOtp).not.toHaveBeenCalled();
    answer?.('tok-late');
    await sent;
    expect(render).toHaveBeenCalledTimes(1);
    expect(signInWithOtp.mock.calls[0]?.[0].options.captchaToken).toBe('tok-late');
    leave();
  });

  it('P1: a token kept past its life is never sent; the tap gets a fresh one', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '1x00000000000000000000AA');
    let answer: ((t: string) => void) | undefined;
    render.mockImplementation((_el, o) => {
      answer = o.callback;
      queueMicrotask(() => o.callback('tok-old'));
      return 'w1';
    });
    reset.mockImplementation(() => queueMicrotask(() => answer?.('tok-fresh')));
    signInWithOtp.mockResolvedValue({ error: null });
    const leave = prepareCaptcha();
    await vi.advanceTimersByTimeAsync(0);
    vi.setSystemTime(Date.now() + FRESH_MS + 1);
    await sendCode('member@example.test');
    expect(signInWithOtp.mock.calls[0]?.[0].options.captchaToken).toBe('tok-fresh');
    leave();
  });

  it('P1: with no site key the screen starts nothing', async () => {
    const leave = prepareCaptcha();
    await new Promise((r) => setTimeout(r, 0));
    expect(render).not.toHaveBeenCalled();
    leave();
  });
});
