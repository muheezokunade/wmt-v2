import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sendCode } from './session';
import { FRESH_MS, STUCK_MS, prepareCaptcha } from './turnstile';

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
    expect(reset).not.toHaveBeenCalled(); // CODE-WAIT: the running check goes on; a reset would begin it again
    answer?.('tok-late');
    await sent;
    expect(render).toHaveBeenCalledTimes(1);
    expect(signInWithOtp.mock.calls[0]?.[0].options.captchaToken).toBe('tok-late');
    leave();
  });

  it('CODE-WAIT: a check that hung is asked again on the tap; one waiting for a tick is left alone', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '1x00000000000000000000AA');
    let o: Record<string, (t?: string) => void> = {};
    render.mockImplementation((_el, given) => {
      o = given as unknown as typeof o;
      return 'w1';
    });
    signInWithOtp.mockResolvedValue({ error: null });
    const now = vi.spyOn(Date, 'now');
    const start = 1_800_000_000_000;
    now.mockReturnValue(start);
    const leave = prepareCaptcha();
    await new Promise((r) => setTimeout(r, 0));
    now.mockReturnValue(start + STUCK_MS + 1);
    o['before-interactive-callback']?.();
    const first = sendCode('member@example.test');
    await new Promise((r) => setTimeout(r, 0));
    expect(reset).not.toHaveBeenCalled();
    o['after-interactive-callback']?.();
    o.callback?.('tok-1');
    await first;
    expect(reset).toHaveBeenCalledTimes(1); // the next token
    now.mockReturnValue(start + 3 * STUCK_MS);
    const second = sendCode('member@example.test');
    await new Promise((r) => setTimeout(r, 0));
    expect(reset).toHaveBeenCalledTimes(2); // hung
    o.callback?.('tok-2');
    await second;
    expect(signInWithOtp.mock.calls.map((c) => c[0].options.captchaToken)).toEqual(['tok-1', 'tok-2']);
    leave();
    now.mockRestore();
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

  // Claude 4's read of #1047.
  describe('CODE-WAIT: the read', () => {
    const KEY = '1x00000000000000000000AA';
    type Cb = Record<string, (t?: string) => void>;
    function capture() {
      const seen: Cb[] = [];
      render.mockImplementation((_el, given) => {
        seen.push(given as unknown as Cb);
        return `w${seen.length}`;
      });
      return seen;
    }

    it('a check that hangs after an early tap is asked again once, at 30 s, and the code goes out with that token', async () => {
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
      vi.stubEnv('VITE_TURNSTILE_SITE_KEY', KEY);
      const seen = capture();
      signInWithOtp.mockResolvedValue({ error: null });
      const leave = prepareCaptcha();
      await vi.advanceTimersByTimeAsync(10_000);
      const sent = sendCode('member@example.test');
      await vi.advanceTimersByTimeAsync(STUCK_MS - 10_001);
      expect(reset).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(2);
      expect(reset).toHaveBeenCalledTimes(1);
      seen[0]?.callback?.('tok-second');
      await sent;
      expect(signInWithOtp.mock.calls.map((c) => c[0].options.captchaToken)).toEqual(['tok-second']);
      await vi.advanceTimersByTimeAsync(5_000);
      expect(reset).toHaveBeenCalledTimes(2); // only the next token's, after this one was used
      leave();
    });

    it('a check waiting for a tick is left alone, however long it takes', async () => {
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
      vi.stubEnv('VITE_TURNSTILE_SITE_KEY', KEY);
      const seen = capture();
      signInWithOtp.mockResolvedValue({ error: null });
      const leave = prepareCaptcha();
      await vi.advanceTimersByTimeAsync(5_000);
      const sent = sendCode('member@example.test');
      seen[0]?.['before-interactive-callback']?.();
      await vi.advanceTimersByTimeAsync(STUCK_MS + 20_000);
      expect(reset).not.toHaveBeenCalled();
      seen[0]?.callback?.('tok-ticked');
      await sent;
      leave();
    });

    it('two quick requests (code, then resend) get two different tokens, each used once, in order', async () => {
      vi.stubEnv('VITE_TURNSTILE_SITE_KEY', KEY);
      const seen = capture();
      signInWithOtp.mockResolvedValue({ error: null });
      const leave = prepareCaptcha();
      await new Promise((r) => setTimeout(r, 0));
      const one = sendCode('member@example.test');
      const two = sendCode('member@example.test');
      await new Promise((r) => setTimeout(r, 0));
      seen[0]?.callback?.('tok-a');
      await new Promise((r) => setTimeout(r, 0));
      seen[0]?.callback?.('tok-b');
      await Promise.all([one, two]);
      expect(signInWithOtp.mock.calls.map((c) => c[0].options.captchaToken)).toEqual(['tok-a', 'tok-b']);
      expect(render).toHaveBeenCalledTimes(1);
      leave();
    });

    it('a request that timed out never gets a later token; the token is kept for the next tap and used once', async () => {
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
      vi.stubEnv('VITE_TURNSTILE_SITE_KEY', KEY);
      const seen = capture();
      signInWithOtp.mockResolvedValue({ error: null });
      const leave = prepareCaptcha();
      await vi.advanceTimersByTimeAsync(0);
      const late = sendCode('member@example.test').catch(() => 'failed');
      await vi.advanceTimersByTimeAsync(60_001);
      expect(await late).toBe('failed');
      seen[0]?.callback?.('tok-late');
      await sendCode('member@example.test');
      expect(signInWithOtp.mock.calls.map((c) => c[0].options.captchaToken)).toEqual(['tok-late']);
      leave();
    });

    it('React mounting the screen twice: one check, and leaving removes it', async () => {
      vi.stubEnv('VITE_TURNSTILE_SITE_KEY', KEY);
      capture();
      const first = prepareCaptcha();
      first(); // StrictMode's cleanup, before the script answered
      const second = prepareCaptcha();
      await new Promise((r) => setTimeout(r, 0));
      expect(render).toHaveBeenCalledTimes(1);
      second();
      expect(remove).toHaveBeenCalledWith('w1');
    });

    it('leaving in the middle of a check: the waiting request stops at once, and coming back starts one new check', async () => {
      vi.stubEnv('VITE_TURNSTILE_SITE_KEY', KEY);
      const seen = capture();
      signInWithOtp.mockResolvedValue({ error: null });
      const leave = prepareCaptcha();
      await new Promise((r) => setTimeout(r, 0));
      const sent = sendCode('member@example.test').then(() => 'sent', () => 'stopped');
      await new Promise((r) => setTimeout(r, 0));
      leave();
      expect(await sent).toBe('stopped');
      const back = prepareCaptcha();
      await new Promise((r) => setTimeout(r, 0));
      expect(render).toHaveBeenCalledTimes(2);
      seen[1]?.callback?.('tok-back');
      await sendCode('member@example.test');
      expect(signInWithOtp.mock.calls.at(-1)?.[0].options.captchaToken).toBe('tok-back');
      back();
    });

    it('a check that fails: the waiting request stops at once, and the next tap checks on its own', async () => {
      vi.stubEnv('VITE_TURNSTILE_SITE_KEY', KEY);
      const seen = capture();
      signInWithOtp.mockResolvedValue({ error: null });
      const leave = prepareCaptcha();
      await new Promise((r) => setTimeout(r, 0));
      const sent = sendCode('member@example.test').then(() => 'sent', () => 'stopped');
      await new Promise((r) => setTimeout(r, 0));
      seen[0]?.['error-callback']?.();
      expect(await sent).toBe('stopped');
      const again = sendCode('member@example.test');
      await new Promise((r) => setTimeout(r, 0));
      expect(render).toHaveBeenCalledTimes(2);
      seen[1]?.callback?.('tok-own');
      await again;
      expect(signInWithOtp.mock.calls.at(-1)?.[0].options.captchaToken).toBe('tok-own');
      leave();
    });

    it('a tap while Cloudflare\'s script is still loading: one check only (the screen\'s), and its token', async () => {
      vi.stubEnv('VITE_TURNSTILE_SITE_KEY', KEY);
      delete window.turnstile;
      const seen = capture();
      signInWithOtp.mockResolvedValue({ error: null });
      const leave = prepareCaptcha();
      const sent = sendCode('member@example.test');
      await new Promise((r) => setTimeout(r, 0));
      const script = document.head.querySelector<HTMLScriptElement>('script[src*="turnstile"]');
      expect(script).toBeTruthy();
      window.turnstile = { render: render as never, remove, reset } as never;
      script?.onload?.(new Event('load'));
      await new Promise((r) => setTimeout(r, 0));
      expect(render).toHaveBeenCalledTimes(1);
      seen[0]?.callback?.('tok-screen');
      await sent;
      expect(signInWithOtp.mock.calls[0]?.[0].options.captchaToken).toBe('tok-screen');
      leave();
      script?.remove();
    });
  });
});
