// UX audit: N-133 to N-137, N-140 to N-142, P-47.
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderApp } from '../../test/renderApp';
import { imageSet } from './imageSet';

const event = { key: 'gsn-2026', title: 'Goal-Setting Night', subline: '', starts_at: '2026-12-30T19:30:00Z', ends_at: '2026-12-30T21:00:00Z' };
const upcoming = vi.hoisted(() => ({ list: [] as unknown[] }));
vi.mock('../../lib/publicEvents', () => ({ useUpcoming: () => upcoming.list }));
const signedOut = { auth: { status: 'signed-out' as const, user: null } };
afterEach(() => { upcoming.list = []; });

describe('the website', () => {
  it('a wide screen can get the full-size photo, whatever its pixel density', () => {
    expect(imageSet('hero')).toBe('/img/website/hero-1x.webp 480w, /img/website/hero-2x.webp 941w');
    expect(imageSet('wide')).toContain('wide-2x.webp 1672w');
  });
  it('How it works says the 10 days and the admin fee, About no price; each heading comes before its picture', async () => {
    renderApp('/how-it-works', signedOut);
    const steps = await screen.findByText('Pick your daily actions.');
    expect(within(steps.closest('ol')!).getAllByRole('listitem')).toHaveLength(3);
    // LIFE-FIRST (Muheez, 25 Dec): the 10 days are to see if it works for them; the fee is an admin fee.
    expect(screen.getByText('Take 10 days to see if this community works for you. If you stay, there’s a ₦5,000 monthly admin fee. It runs the platform, our challenges and gifts.')).toBeTruthy();
    const day = screen.getByRole('region', { name: 'Your day' });
    expect(day.firstElementChild?.tagName).toBe('H2');
  });
  it('About says what WMT is, and nothing we have not confirmed', async () => {
    renderApp('/about', signedOut);
    expect(await screen.findByRole('heading', { name: 'What we believe' })).toBeTruthy();
    expect(screen.queryByText(/₦/)).toBeNull(); // LIFE-FIRST: no price on About
    // Muheez, 22 Dec: About doesn't name who runs WMT.
    expect(screen.queryByText(/run by|Who runs it/)).toBeNull();
  });
  it('Join: the event line is a link, and gone when there is none', async () => {
    upcoming.list = [event];
    const { unmount } = renderApp('/join/2027', signedOut);
    const link = await screen.findByRole('link', { name: 'Free on Wed 30 Dec: Goal-Setting Night →' });
    expect(link.getAttribute('href')).toBe('/events/gsn-2026');
    unmount();
    upcoming.list = [];
    renderApp('/join/2027', signedOut);
    await screen.findByRole('heading', { name: 'What do you want to change in 2027?' });
    expect(screen.queryByText(/Goal-Setting Night/)).toBeNull();
  });
  it('the manifesto keeps Join in its own column and says its last line once', async () => {
    renderApp('/manifesto', signedOut);
    const article = await screen.findByRole('article');
    expect(within(article).getByRole('link', { name: 'Join WMT 2027' })).toBeTruthy();
    expect(screen.getAllByText('One day. One goal. One another.')).toHaveLength(1);
  });
  it('a certificate code can be tried again on the page', async () => {
    const { router } = renderApp('/verify/WMT-NOPE', signedOut);
    const field = (await screen.findByLabelText('Certificate code', {}, { timeout: 5000 })) as HTMLInputElement;
    expect(field.value).toBe('WMT-NOPE');
    await userEvent.clear(field);
    await userEvent.type(field, ' wmt-abcd-12 {Enter}');
    await waitFor(() => expect(router.state.location.pathname).toBe('/verify/WMT-ABCD-12'));
    expect(screen.getByRole('link', { name: 'Contact WMT' }).getAttribute('href')).toBe('/contact');
  });
});
