import { afterEach, describe, expect, it, vi } from 'vitest';
import { INTERACTIVE_EVENT, captchaToken } from './turnstile';

// 21 Dec (a member on Muheez's WhatsApp): "Sending…" hung because "Verify you are human" was pinned to
// the bottom of the screen, below the fold. On a screen with an anchor the box goes in the page there,
// and the screen hears when Cloudflare wants the tick.
type Options = Record<string, (arg?: string) => void>;
const render = vi.fn<(el: HTMLElement, o: Options) => string>();

afterEach(() => {
  vi.unstubAllEnvs();
  render.mockReset();
  delete window.turnstile;
  document.body.innerHTML = '';
});

describe('sign-in human check placement', () => {
  it('puts the box in the page anchor, not fixed at the bottom, and announces the tick', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '1x00000000000000000000AA');
    document.body.innerHTML = '<form><div data-turnstile-anchor></div></form>';
    const heard: boolean[] = [];
    window.addEventListener(INTERACTIVE_EVENT, (e) => heard.push((e as CustomEvent<{ needed: boolean }>).detail.needed));
    let inAnchor = false;
    let fixed = true;
    render.mockImplementation((el, o) => {
      inAnchor = el.parentElement?.hasAttribute('data-turnstile-anchor') ?? false;
      fixed = el.style.position === 'fixed';
      queueMicrotask(() => {
        o['before-interactive-callback']?.();
        o['after-interactive-callback']?.();
        o.callback?.('tok');
      });
      return 'w1';
    });
    window.turnstile = { render: render as never, remove: vi.fn() };
    await expect(captchaToken()).resolves.toBe('tok');
    expect(inAnchor).toBe(true);
    expect(fixed).toBe(false);
    expect(heard).toEqual([true, false, false]);
  });

  it('falls back to the bottom of the screen where there is no anchor', async () => {
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '1x00000000000000000000AA');
    let fixed = false;
    render.mockImplementation((el, o) => {
      fixed = el.style.position === 'fixed';
      queueMicrotask(() => o.callback?.('tok'));
      return 'w1';
    });
    window.turnstile = { render: render as never, remove: vi.fn() };
    await captchaToken();
    expect(fixed).toBe(true);
  });
});
