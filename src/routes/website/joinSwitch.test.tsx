// JOIN-SWITCH (Muheez, 22 Dec): sign-ups open at launch, now 26 December (Muheez, 24 Dec). Until then the public pages say so, and point to
// the current site's sign-up. The page asks the database, so opening them needs no build.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as events from '../../lib/publicEvents';
import { joinSoon, joinWhen } from '../../lib/joinOpen';
import { keepFriendCode, readFriendCode } from '../../lib/friendCode';
import { SignUps } from '../admin/SignUps';
import { JoinLink } from './JoinLink';
import { JoinSeason } from './JoinSeason';
import { Landing } from './Landing';
import { Info } from './Website';

const NIGHT = { key: 'goal-setting-night-2027', title: 'Goal-Setting Night', subline: '', starts_at: '2026-12-30T19:30:00Z', ends_at: '2026-12-30T21:30:00Z' };
const EVE = Date.parse('2026-12-22T09:00:00Z');
const join = (path = '/join/2027') => render(
  <MemoryRouter initialEntries={[path]}><Routes><Route path="/join/:season" element={<JoinSeason />} /></Routes></MemoryRouter>,
);
/** The database's answer to "is 2027 open?", which can change. */
let answer: boolean | 'offline';
const ask = vi.fn(async (url: string) => {
  if (answer === 'offline') throw new TypeError('offline');
  return String(url).endsWith('/rpc/season_open') ? Response.json(answer) : Response.json({ error: 'join_closed' }, { status: 403 });
});
beforeEach(() => {
  vi.stubEnv('VITE_SUPABASE_URL', 'https://db.example.test');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'k');
  vi.stubEnv('VITE_WMT_BUILD', 'production');
  vi.stubGlobal('fetch', ask);
  vi.spyOn(Date, 'now').mockReturnValue(EVE);
  vi.spyOn(events, 'useUpcoming').mockReturnValue([NIGHT]);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); ask.mockClear(); window.localStorage.clear(); });

describe('JOIN-SWITCH: while sign-ups are closed', () => {
  beforeEach(() => { answer = false; });

  it('the Join page says when they open, links to the current sign-up, and keeps a friend’s code', async () => {
    keepFriendCode('?friend=k7mq2rxa', EVE);
    join('/join/2027?friend=k7mq2rxa');
    expect(await screen.findByRole('heading', { level: 1, name: 'Sign-ups open on 26 December' })).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByRole('link', { name: 'Sign up today' }).getAttribute('href')).toBe('https://wemovetomorrow.com/2027');
    expect(screen.getByText(/Your friend’s invite is saved on this device/)).toBeTruthy();
    expect(readFriendCode(EVE)).toBe('K7MQ2RXA');
    expect(screen.getByRole('link', { name: 'Goal-Setting Night' }).getAttribute('href')).toBe('/events/goal-setting-night-2027');
    expect(screen.getAllByRole('link', { name: 'Sign in' }).at(-1)!.getAttribute('href')).toBe('/signin');
  });

  it('the home page and the other public pages don’t say Join, and ask once between them', async () => {
    const home = render(<Landing />);
    await waitFor(() => expect(ask).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
    expect(home.container.textContent).not.toMatch(/Join WMT/);
    expect(screen.getAllByRole('link', { name: /^Opens 26 Dec/ }).every((a) => a.getAttribute('href') === '/join/2027')).toBe(true);
    // What someone can do today comes first.
    expect(screen.getAllByRole('region')[0]!.querySelector('[class*=buttons] a')?.textContent).toBe('Goal-Setting Night');
    expect(ask).toHaveBeenCalledTimes(1);
    home.unmount();
    const about = render(<MemoryRouter initialEntries={['/about']}><Info /></MemoryRouter>);
    expect(await screen.findAllByRole('link', { name: 'Opens 26 December' })).not.toHaveLength(0);
    expect(about.container.textContent).not.toMatch(/Join WMT/);
  });

  it('a page someone is waiting on opens by itself within 20 seconds', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    join();
    await screen.findByRole('heading', { level: 1, name: 'Sign-ups open on 26 December' });
    answer = true;
    await act(async () => { vi.advanceTimersByTime(20_000); });
    expect(await screen.findByRole('heading', { level: 1, name: 'What do you want to change in 2027?' })).toBeTruthy();
  });

  it('a page left open since before they closed: the database refuses, and the page says why', async () => {
    answer = true;
    vi.stubEnv('VITE_WEBSITE_REGISTRATION_URL', 'https://registration.example.test');
    join();
    // LIFE-FIRST: what they want to change first, their details second.
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Study' }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.change(await screen.findByLabelText('First name'), { target: { value: 'Example' } });
    fireEvent.change(screen.getByLabelText('WhatsApp number'), { target: { value: '0801 234 5678' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'example@example.test' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save my place' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Sign-ups open on 26 December' })).toBeTruthy();
  });
});

describe('JOIN-SWITCH: open, or no answer', () => {
  it('open: the form, as before', async () => {
    answer = true;
    join();
    expect(await screen.findByRole('heading', { level: 1, name: 'What do you want to change in 2027?' })).toBeTruthy();
  });
  it.each([['on the night', '2026-12-30T22:59:00Z', true], ['from midnight in Lagos', '2026-12-30T23:00:00Z', false]])('%s, the form and "Your place is saved" name the Goal-Setting Night or not', async (_when, now, named) => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse(now));
    vi.stubEnv('VITE_WEBSITE_REGISTRATION_URL', 'https://registration.example.test');
    // The form names the next open event, so the night goes from it when the event is over.
    vi.mocked(events.useUpcoming).mockReturnValue(named ? [NIGHT] : []);
    vi.stubGlobal('fetch', async (url: string) => (String(url).endsWith('/rpc/season_open') ? Response.json(true) : Response.json({ ok: true })));
    const { container } = join();
    // LIFE-FIRST: what they want to change first, their details second.
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Study' }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.change(await screen.findByLabelText('First name'), { target: { value: 'Example' } });
    expect(/Goal-Setting Night/.test(container.textContent!)).toBe(named);
    fireEvent.change(screen.getByLabelText('WhatsApp number'), { target: { value: '0801 234 5678' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'example@example.test' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save my place' }));
    // The button they tapped is gone, so a screen reader goes on from the heading.
    const saved = await screen.findByRole('heading', { level: 1, name: 'Your place is saved' });
    expect(document.activeElement).toBe(saved);
    expect(/Goal-Setting Night/.test(container.textContent!)).toBe(named);
    expect(screen.queryByRole('link', { name: 'Add to my calendar' }) !== null).toBe(named);
  });
  it('every Join button outside the home page says when, while sign-ups are closed (#734)', async () => {
    answer = false;
    render(<MemoryRouter><JoinLink /></MemoryRouter>);
    expect((await screen.findByRole('link', { name: 'Opens 26 December' })).getAttribute('href')).toBe('/join/2027');
  });
  it('#750 UX pass: "Get a code by email" carries the email she just saved her place with to the sign-in screen, in this tab only', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-30T20:00:00Z'));
    vi.stubEnv('VITE_WEBSITE_REGISTRATION_URL', 'https://registration.example.test');
    vi.stubGlobal('fetch', async (url: string) => (String(url).endsWith('/rpc/season_open') ? Response.json(true) : Response.json({ ok: true })));
    window.sessionStorage.clear();
    join();
    // LIFE-FIRST: what they want to change first, their details second.
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Study' }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.change(await screen.findByLabelText('First name'), { target: { value: 'Example' } });
    fireEvent.change(screen.getByLabelText('WhatsApp number'), { target: { value: '0801 234 5678' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: ' Example@Example.test ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save my place' }));
    await screen.findByRole('heading', { level: 1, name: 'Your place is saved' });
    const open = screen.getByRole('link', { name: 'Get a code by email' });
    open.addEventListener('click', (event) => event.preventDefault());
    fireEvent.click(open);
    expect(window.sessionStorage.getItem('wmt.join-email')).toBe('example@example.test');
    expect(window.localStorage.getItem('wmt.join-email')).toBeNull();
    window.sessionStorage.clear();
  });

  // #27, 23 Dec: on a slow line every page said "Opens 30 December" for a second on launch night, with sign-ups open.
  it('no answer yet, or no connection: nothing about dates, whatever it was last time on this device', async () => {
    window.localStorage.setItem('wmt.join', 'closed');
    let reply: (value: Response) => void = () => {};
    ask.mockImplementationOnce(() => new Promise((done) => { reply = done; }));
    const home = render(<Landing />);
    expect(home.container.textContent).not.toMatch(/Opens|open on/);
    expect(screen.getAllByRole('link', { name: /^Join WMT/ })).not.toHaveLength(0);
    await act(async () => reply(Response.json(false)));
    expect(home.container.textContent).toMatch(/Opens 26 Dec/);
  });
  it('no connection: the form opens, and the database has the last word', async () => {
    answer = 'offline';
    join();
    expect(await screen.findByRole('heading', { level: 1, name: 'What do you want to change in 2027?' })).toBeTruthy();
    expect(screen.queryByText(/26 December/)).toBeNull();
  });
  it('from the 26th it no longer names the day', () => {
    const after = Date.parse('2026-12-26T08:00:00Z');
    expect([joinSoon(EVE), joinWhen(EVE), joinSoon(after), joinWhen(after)]).toEqual(['Opens 26 December', 'on 26 December', 'Opening soon', 'very soon']);
  });
});

describe('JOIN-SWITCH: the owner’s switch', () => {
  it('asks first, then opens; a refusal is said and changes nothing', async () => {
    const change = vi.fn<(open: boolean) => Promise<void>>().mockRejectedValueOnce({ message: 'not_allowed' }).mockResolvedValue(undefined);
    const view = render(<SignUps open={false} change={change} />);
    await userEvent.click(screen.getByRole('button', { name: 'Open sign-ups' }));
    expect(change).not.toHaveBeenCalled();
    const confirm = () => screen.getByRole('dialog').querySelectorAll('button');
    await userEvent.click([...confirm()].find((b) => b.textContent === 'Open sign-ups')!);
    expect((await screen.findByRole('alert')).textContent).toMatch(/Only WMT’s owner/);
    await userEvent.click([...confirm()].find((b) => b.textContent === 'Open sign-ups')!);
    expect(change).toHaveBeenLastCalledWith(true);
    view.rerender(<SignUps open change={change} />);
    expect(screen.getByRole('heading', { name: 'Sign-ups are open' })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('Open. Anyone can sign up from now.');
  });
});
