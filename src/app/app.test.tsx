import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderApp } from '../test/renderApp';
import { iosBrowser, isIosBrowser } from './installPrompt';

// Signed in as a member of one Space (F-06 puts the tabs behind sign-in).
const open = (path: string) => renderApp(path);

describe('app shell', () => {
  it('opens Today and shows the five tabs', async () => {
    open('/today');
    expect(await screen.findByRole('heading', { level: 1, name: 'Today' })).toBeTruthy();
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect([...nav.querySelectorAll('a')].map((a) => a.textContent)).toEqual(['Today', 'Goals', 'Community', 'Grow', 'You']);
    expect(screen.getByRole('link', { name: 'Today' }).getAttribute('aria-current')).toBe('page');
  });

  it('opens Grow on Qur\'an and keeps Grow as the current tab', async () => {
    open('/grow');
    expect(await screen.findByRole('tab', { name: "Qur'an", selected: true })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Grow' }).getAttribute('aria-current')).toBe('page');
  });

  it('shows the Goals year view from its own route', async () => {
    open('/goals/year');
    expect(await screen.findByRole('tab', { name: 'Year', selected: true })).toBeTruthy();
  });

  it('shows Page not found for an unknown path', async () => {
    open('/nowhere');
    expect(await screen.findByText('Page not found')).toBeTruthy();
  });
});

describe('install prompt', () => {
  it('names the right Share button for Safari and Chrome on iPhone', () => {
    const safari = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
    const chrome = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1';
    const firefox = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/133.0 Mobile/15E148 Safari/605.1.15';
    expect(iosBrowser(safari)).toBe('safari');
    expect(iosBrowser(chrome)).toBe('chrome');
    expect(iosBrowser(firefox)).toBe('other');
    expect(isIosBrowser(chrome)).toBe(true);
  });

  it('recognises iPhone Safari and not Android Chrome', () => {
    expect(isIosBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile Safari/604.1')).toBe(true);
    expect(isIosBrowser('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36')).toBe(false);
  });
});

describe('public pages', () => {
  it.each([
    ['/privacy', 'Privacy'],
    ['/privacy/', 'Privacy'],
    ['/terms', 'Terms of Service'],
    ['/terms/', 'Terms of Service'],
    ['/contact', 'Contact WMT'],
  ])('%s renders its page', async (path, heading) => {
    open(path);
    expect(await screen.findByRole('heading', { level: 1, name: heading })).toBeTruthy();
  });

  it('terms say leaving is free, and never say cancel anytime', async () => {
    open('/terms');
    expect(await screen.findByText('Leaving is free.')).toBeTruthy();
    expect(document.body.textContent).toMatch(/What you've already paid isn't refunded/);
    expect(document.body.textContent).not.toMatch(/early-exit/i);
    expect(document.body.textContent).not.toMatch(/cancel any ?time/i);
    expect(document.body.textContent).toMatch(/18 or over/);
  });

  it('privacy says the family of ten sees your day and that you must be 18', async () => {
    open('/privacy');
    expect(await screen.findByText(/Your family sees how your day is going\./)).toBeTruthy();
    // No screen shows a family someone's goals or actions, so nothing may say it does.
    expect(document.body.textContent).toMatch(/They can't see your goals or your actions\./);
    expect(document.body.textContent).toMatch(/18 or over/);
  });

  it('the 404 page leads a visitor home or to joining (UX audit N-15)', async () => {
    open('/no-such-page');
    expect(await screen.findByRole('heading', { level: 1, name: 'Page not found' })).toBeTruthy();
    const main = within(screen.getByRole('main'));
    expect(main.getByRole('link', { name: 'Home' }).getAttribute('href')).toBe('/');
    expect(main.getByRole('link', { name: 'Join WMT 2027' }).getAttribute('href')).toBe('/join/2027');
  });
});

describe('screen titles and focus (UI audit finding 6)', () => {
  it('names the screen in the page title, and focuses the new heading after a move', async () => {
    const user = (await import('@testing-library/user-event')).default.setup();
    open('/today');
    await screen.findByRole('heading', { level: 1, name: 'Today' });
    // The title is set in RouteFocus's effect, which can run a moment after the screen's heading is drawn (the router
    // moves inside a transition). Under CI's load reading it at once failed (Reviewer, #27, 23 Dec), so wait for it.
    await waitFor(() => expect(document.title).toBe('Today · WMT'));
    await user.click(screen.getByRole('link', { name: /^Goals/ }));
    const heading = await screen.findByRole('heading', { level: 1, name: 'Goals' });
    await waitFor(() => expect(document.title).toBe('Goals · WMT'));
    await waitFor(() => expect(document.activeElement).toBe(heading));
  });
});

describe('admin console shell (UI audit finding 7)', () => {
  it('gives admin screens their own sidebar, and member screens none', async () => {
    const { TEST_SPACE } = await import('../test/renderApp');
    const admin = renderApp('/admin/requests', { spaces: [{ ...TEST_SPACE, role: 'admin' }] });
    const nav = await screen.findByRole('navigation', { name: 'Admin' });
    expect(nav.querySelector('a[href="/admin/members"]')).toBeTruthy();
    expect(nav.querySelector('a[href="/admin/requests"]')?.getAttribute('aria-current')).toBe('page');
    // OWNER-ONLY (800000): free days and payments are the owner's, so an admin's menu leaves them out.
    expect(nav.querySelector('a[href="/admin/free-days"]')).toBeNull();
    expect(nav.querySelector('a[href="/admin/payments"]')).toBeNull();
    admin.unmount();
    renderApp('/today');
    await screen.findByRole('heading', { level: 1, name: 'Today' });
    expect(screen.queryByRole('navigation', { name: 'Admin' })).toBeNull();
  });
});
