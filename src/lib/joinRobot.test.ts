import { afterEach, describe, expect, it, vi } from 'vitest';
import { registerSeason } from './seasonJoin';
import { registerForEvent, registrationProblem } from './events';

// TURNSTILE-JOIN: made-up keys and people only. Cloudflare's widget is stood in for by window.turnstile.
const details = { season: '2027', name: 'Example', email: 'example@example.test', phone: '+2348012345678', focus: ['Study'] };
const form = { firstName: 'Aisha', email: 'aisha@example.test', phone: '0801 234 5678', reminder: true, contact: false };

function widget(outcome: 'pass' | 'fail') {
  const render = vi.fn((_slot: HTMLElement, options: Record<string, unknown>) => {
    setTimeout(() => (outcome === 'pass' ? (options.callback as (t: string) => void)('made-up-token') : (options['error-callback'] as () => void)()));
    return 'widget-1';
  });
  vi.stubGlobal('turnstile', { render, remove: vi.fn() });
  return render;
}
const sentBody = (send: ReturnType<typeof vi.fn>) => JSON.parse(String((send.mock.calls[0]![1] as RequestInit).body)) as Record<string, unknown>;

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('TURNSTILE-JOIN in the app', () => {
  it('off (no JOIN_TURNSTILE, even with the site key): no widget and no token, exactly as today', async () => {
    vi.stubEnv('VITE_WEBSITE_REGISTRATION_URL', 'https://registration.example.test');
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'made-up-site-key');
    const render = widget('pass');
    const send = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', send);
    await registerSeason(details);
    expect(render).not.toHaveBeenCalled();
    expect(sentBody(send)).toEqual(details);
  });

  it('on: the Join page sends a token made for "join", and the event page one for "event"', async () => {
    vi.stubEnv('VITE_WEBSITE_REGISTRATION_URL', 'https://registration.example.test');
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'made-up-site-key');
    vi.stubEnv('VITE_JOIN_TURNSTILE', 'on');
    const render = widget('pass');
    const send = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', send);
    await registerSeason(details);
    expect(sentBody(send)).toEqual({ ...details, turnstile: 'made-up-token' });
    expect(render.mock.calls[0]![1].action).toBe('join');

    const eventSend = vi.fn(async () => Response.json({ title: 'Night', starts_at: null, ends_at: null, meet_link: null, whatsapp_link: null, token: 't' }));
    await registerForEvent('goal-setting-night-2027', form, eventSend as unknown as typeof fetch);
    expect(sentBody(eventSend).turnstile).toBe('made-up-token');
    expect(render.mock.calls[1]![1].action).toBe('event');
  });

  it('when the browser can\'t be checked, nothing is sent and the person is told plainly', async () => {
    vi.stubEnv('VITE_WEBSITE_REGISTRATION_URL', 'https://registration.example.test');
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'made-up-site-key');
    vi.stubEnv('VITE_JOIN_TURNSTILE', 'on');
    widget('fail');
    const send = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', send);
    await expect(registerSeason(details)).rejects.toThrow('robot_check');
    const error = await registerForEvent('goal-setting-night-2027', form, send as unknown as typeof fetch).catch((e: unknown) => e);
    expect(registrationProblem(error)).toBe('We couldn’t check this browser just now. Try again in a moment.');
    expect(send).not.toHaveBeenCalled();
  });

  it('the Worker\'s refusal (403 robot_check) is told the same way', async () => {
    vi.stubEnv('VITE_WEBSITE_REGISTRATION_URL', 'https://registration.example.test');
    const send = vi.fn(async () => Response.json({ error: 'robot_check' }, { status: 403 }));
    vi.stubGlobal('fetch', send);
    await expect(registerSeason(details)).rejects.toThrow('robot_check');
    const error = await registerForEvent('goal-setting-night-2027', form, send as unknown as typeof fetch).catch((e: unknown) => e);
    expect(registrationProblem(error)).toBe('We couldn’t check this browser just now. Try again in a moment.');
  });
});
