import { readFileSync } from 'node:fs';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { routes } from '../../app/routes';
import { startAppUpdates } from '../../app/appUpdate';
import { oldSignUpOpen } from '../../lib/joinOpen';
import { whereItOpens } from '../../lib/mainAddress';
import { mainGate } from '../../lib/mainGate';
import { Moved } from './Moved';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); delete document.documentElement.dataset.mainAddress; });

describe('MAIN-ADDRESS: the pages on wemovetomorrow.com', () => {
  /** The app's pages that open there, by the rule that sends the rest on. */
  const here = routes.flatMap((r) => (r.path && r.path !== '*' && whereItOpens(new URL('https://wemovetomorrow.com' + r.path.replace(':key', 'x'))) === null ? [r.path] : [])).sort();

  it('are the ones people read, and nothing of the app', () => {
    expect(here).toEqual(['/', '/about', '/contact', '/events/:key', '/events/:key/recording', '/goal-setting-night', '/how-it-works', '/manifesto', '/privacy', '/rules', '/terms']);
  });

  it('a link to anything else leaves for the app before the router takes it; the rest are left alone', () => {
    const leave = vi.fn(), taken = vi.fn((event: { preventDefault: () => void }) => event.preventDefault());
    const place = new URL('https://wemovetomorrow.com/about');
    vi.stubGlobal('location', Object.assign(place, { assign: vi.fn(), replace: vi.fn() }));
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    document.head.insertAdjacentHTML('beforeend', '<link rel="manifest" href="/manifest.webmanifest">');
    expect(mainGate(leave)).toBe('here');
    expect(document.querySelector('link[rel="manifest"]')).toBeNull();
    expect(document.querySelector('link[rel="canonical"]')!.getAttribute('href')).toBe('https://wemovetomorrow.com/about');
    expect('mainAddress' in document.documentElement.dataset).toBe(true);
    const page = render(<div onClick={taken}>{[['in', 'https://wemovetomorrow.com/signin'], ['rules', 'https://wemovetomorrow.com/rules'], ['chat', 'https://wa.me/1']].map(([name, href]) => <a key={name} href={href}><b>{name}</b></a>)}</div>);
    fireEvent.click(page.getByText('in'));
    expect(leave.mock.calls).toEqual([['https://app.wemovetomorrow.com/signin']]);
    expect(taken).not.toHaveBeenCalled();
    fireEvent.click(page.getByText('rules'));
    fireEvent.click(page.getByText('chat'));
    expect(leave).toHaveBeenCalledTimes(1);
    expect(taken).toHaveBeenCalledTimes(2);
    const register = vi.fn();
    vi.stubGlobal('navigator', { serviceWorker: { register, addEventListener: vi.fn() } });
    vi.stubEnv('DEV', false);
    startAppUpdates();
    vi.unstubAllEnvs();
    expect(register).not.toHaveBeenCalled(); // Or the worker that ends itself would load the page again, for ever.
  });

  // Reviewer, 24 Dec: the old app takes sign-ups until its address changes, at 12:00 Lagos on Sunday 27 December.
  it('MOVED-HERE: an old address opened here goes on with the mark; Join and www. without it (the pages\' own links: above)', () => {
    const go = (href: string) => {
      const replace = vi.fn();
      vi.stubGlobal('location', Object.assign(new URL(href), { assign: vi.fn(), replace }));
      vi.stubGlobal('matchMedia', () => ({ matches: false }));
      mainGate(vi.fn());
      vi.unstubAllGlobals();
      return replace.mock.calls[0]?.[0] as string | undefined;
    };
    expect(go('https://wemovetomorrow.com/dashboard')).toBe('https://app.wemovetomorrow.com/today?wmt_moved=1');
    expect(go('https://wemovetomorrow.com/login?onboarding=continue')).toBe('https://app.wemovetomorrow.com/signin?wmt_moved=1');
    expect(go('https://wemovetomorrow.com/forgot-password')).toBe('https://app.wemovetomorrow.com/signin?wmt_moved=1');
    expect(go('https://wemovetomorrow.com/signup')).toBe('https://app.wemovetomorrow.com/join/2027');
    expect(go('https://www.wemovetomorrow.com/about')).toBe('https://wemovetomorrow.com/about');
  });

  it('the old app\'s sign-up is offered until its address changes at 12:00 on Sunday 27 December, then never: its address is these pages', () => {
    expect(oldSignUpOpen(Date.parse('2026-12-27T10:59:59Z'))).toBe(true);
    expect(oldSignUpOpen(Date.parse('2026-12-27T11:00:00Z'))).toBe(false);
  });

  it('the old app\'s icon opens a page that says what to do', async () => {
    const user = userEvent.setup(); // With its own clipboard.
    render(<Moved />);
    expect(screen.getByRole('heading', { level: 1, name: 'WMT has a new app' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open the new app' }).getAttribute('href')).toBe('https://app.wemovetomorrow.com/signin');
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Open app.wemovetomorrow.com in Chrome, and sign in with the same email you used here.',
      'Tap Install WMT, or the ⋮ menu, then Add to Home screen.',
      'Delete this old icon.',
    ]);
    await user.click(screen.getByRole('button', { name: 'Copy the address' }));
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeTruthy();
  });

  it('a link shared in WhatsApp has a title and a picture, and links already shared keep theirs', () => {
    const html = readFileSync('index.html', 'utf8');
    expect(html).toContain('<meta property="og:title" content="We Move Tomorrow" />');
    // LINK-PICTURE: a new address, so WhatsApp fetches it instead of the old app's picture it kept. Under 300 KB.
    expect(html).toContain('<meta property="og:image" content="https://wemovetomorrow.com/img/website/wmt-link.jpg" />');
    const picture = readFileSync('public/img/website/wmt-link.jpg');
    expect(picture.subarray(0, 3).toString('hex')).toBe('ffd8ff');
    expect(picture.length).toBeLessThan(300_000);
    expect(readFileSync('public/og-image.png').subarray(1, 4).toString()).toBe('PNG');
  });

  it('the old public pages have moved for search engines too, and the sitemap lists only pages that open there', () => {
    const redirects = readFileSync('public/_redirects', 'utf8');
    for (const line of [/^\/resources\s+\/how-it-works\s+301$/m, /^\/muslim-accountability-community\s+\/about\s+301$/m]) expect(redirects).toMatch(line);
    expect(redirects.trim().split('\n').at(-1)).toMatch(/^\/\*\s+\/index\.html\s+200$/); // The app's own line stays last.
    const listed = [...readFileSync('public/sitemap.xml', 'utf8').matchAll(/<loc>https:\/\/wemovetomorrow\.com([^<]*)<\/loc>/g)].map((m) => m[1]);
    expect(listed.length).toBeGreaterThan(5);
    for (const path of listed) expect(here).toContain(path);
  });
});
