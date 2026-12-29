// SIGNUP-NEXT (Reviewer #830 10:30): a non-Gmail email gets its code first; the Join page comes back to "Your place is saved"
// after Google's back button or a restart, the same day on the same phone; one Gmail mailbox is one membership.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as events from '../../lib/publicEvents';
import * as auth from '../../lib/auth';
import { isGmail, JOIN_DIRECT_WHY, keepJoinIntent, savedPlaceToday } from '../../lib/joinDirect';
import { JoinSeason } from './JoinSeason';

const NIGHT = Date.parse('2026-12-30T19:00:00Z');
const join = () => render(<MemoryRouter initialEntries={['/join/2027']}><Routes><Route path="/join/:season" element={<JoinSeason />} /></Routes></MemoryRouter>);
let now = NIGHT;
beforeEach(() => {
  now = NIGHT;
  vi.stubEnv('VITE_SUPABASE_URL', 'https://db.example.test');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'k');
  vi.stubEnv('VITE_WMT_BUILD', 'production');
  vi.stubEnv('VITE_WEBSITE_REGISTRATION_URL', 'https://registration.example.test');
  vi.stubGlobal('fetch', async (url: string) => (String(url).endsWith('/rpc/season_open') ? Response.json(true) : Response.json({ ok: true })));
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  vi.spyOn(events, 'useUpcoming').mockReturnValue([]);
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.localStorage.clear(); window.sessionStorage.clear(); });

async function save(email: string) {
  join();
  fireEvent.click(await screen.findByRole('checkbox', { name: 'Study' }));
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  fireEvent.change(await screen.findByLabelText('First name'), { target: { value: 'Example' } });
  fireEvent.change(screen.getByLabelText('WhatsApp number'), { target: { value: '0801 234 5678' } });
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: email } });
  fireEvent.click(screen.getByRole('button', { name: 'Save my place' }));
  await screen.findByRole('heading', { level: 1, name: 'Your place is saved' });
}
/** The order of the sign-in buttons on "Your place is saved". */
const order = () => [...document.querySelectorAll('main a, main button')].map((b) => b.textContent?.trim()).filter((t) => t === 'Get a code by email' || t === 'Continue with Google');

describe('SIGNUP-NEXT: the code first for an email that isn\'t Gmail', () => {
  it('isGmail: gmail.com and googlemail.com, any case', () => {
    expect([isGmail('A@Gmail.com'), isGmail('a@googlemail.com '), isGmail('a@yahoo.com'), isGmail('a@gmail.com.ng')]).toEqual([true, true, false, false]);
  });

  it('Yahoo: "We\'ll send a code to…", the code first, Google second', async () => {
    await save('example@yahoo.example');
    expect(screen.getByText(/We’ll send a code to/)).toBeTruthy();
    expect(order()).toEqual(['Get a code by email', 'Continue with Google']);
  });

  it('Gmail: Google first, as before', async () => {
    await save('example@gmail.com');
    expect(screen.getByText(/Use the Google account for/)).toBeTruthy();
    expect(order()).toEqual(['Continue with Google', 'Get a code by email']);
  });
});

describe('SIGNUP-NEXT: "Your place is saved" comes back the same day', () => {
  it('after a restart (the page opened again), the same day: "Your place is saved", not the form', async () => {
    await save('example@gmail.com');
    cleanup();
    window.sessionStorage.clear(); // a restart: this tab's storage is gone, the phone's stays
    now = NIGHT + 2 * 3600_000;
    join();
    expect(await screen.findByRole('heading', { level: 1, name: 'Your place is saved' })).toBeTruthy();
    expect(screen.getByText('the email you saved your place with')).toBeTruthy();
  });

  it('after a restart, a Yahoo or work address: the code first, with "the email you saved your place with" (c844, 1)', async () => {
    await save('example@yahoo.example');
    expect(JSON.parse(window.localStorage.getItem('wmt.join-intent')!)).toEqual({ season: '2027', at: NIGHT, saved: true, savedAt: NIGHT, gmail: false });
    cleanup();
    window.sessionStorage.clear();
    join();
    await screen.findByRole('heading', { level: 1, name: 'Your place is saved' });
    expect(screen.getByText('the email you saved your place with')).toBeTruthy();
    expect(screen.getByText(/We’ll send a code to/)).toBeTruthy();
    expect(order()).toEqual(['Get a code by email', 'Continue with Google']);
  });

  it('a saved place kept before the flag existed: Google first, as now', async () => {
    window.localStorage.setItem('wmt.join-intent', JSON.stringify({ season: '2027', at: NIGHT, saved: true }));
    join();
    await screen.findByRole('heading', { level: 1, name: 'Your place is saved' });
    expect(order()).toEqual(['Continue with Google', 'Get a code by email']);
  });

  it('the next day in Lagos (from midnight): the form again', async () => {
    await save('example@gmail.com');
    cleanup();
    now = Date.parse('2026-12-30T23:00:00Z'); // 00:00 on the 31st in Lagos
    expect(savedPlaceToday(now)).toBeNull();
    join();
    expect(await screen.findByRole('heading', { level: 1, name: 'What do you want to change in 2027?' })).toBeTruthy();
  });

  it('"Save a place with another email" goes back to the form and forgets it', async () => {
    await save('example@gmail.com');
    cleanup();
    join();
    fireEvent.click(await screen.findByRole('button', { name: 'Save a place with another email' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'What do you want to change in 2027?' })).toBeTruthy();
    expect(savedPlaceToday()).toBeNull();
  });

  it('nothing more is kept than before: the wish to join with "saved", and the email in this tab only', async () => {
    await save('Example@Gmail.com');
    expect(JSON.parse(window.localStorage.getItem('wmt.join-intent')!)).toEqual({ season: '2027', at: NIGHT, saved: true, savedAt: NIGHT, gmail: true });
    expect(window.localStorage.getItem('wmt.place-email')).toBeNull();
    expect(window.sessionStorage.getItem('wmt.place-email')).toBe('example@gmail.com');
  });

  // Reviewer 14:59, 1: the sign-in buttons write the wish to join again; that must not forget the saved place.
  it('save, tap Continue with Google, load the page afresh: "Your place is saved"', async () => {
    const google = vi.spyOn(auth, 'signInWithGoogle').mockResolvedValue(undefined as never);
    await save('example@gmail.com');
    now = NIGHT + 60_000;
    fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }));
    expect(google).toHaveBeenCalled();
    expect(JSON.parse(window.localStorage.getItem('wmt.join-intent')!)).toEqual({ season: '2027', at: NIGHT + 60_000, saved: true, savedAt: NIGHT, gmail: true });
    cleanup();
    window.sessionStorage.clear();
    now = NIGHT + 600_000;
    join();
    expect(await screen.findByRole('heading', { level: 1, name: 'Your place is saved' })).toBeTruthy();
    expect(order()).toEqual(['Continue with Google', 'Get a code by email']);
  });

  it('save, tap Get a code by email, load the page afresh: "Your place is saved", the code still first', async () => {
    await save('example@yahoo.example');
    fireEvent.click(screen.getByRole('link', { name: 'Get a code by email' }));
    cleanup();
    window.sessionStorage.clear();
    join();
    expect(await screen.findByRole('heading', { level: 1, name: 'Your place is saved' })).toBeTruthy();
    expect(order()).toEqual(['Get a code by email', 'Continue with Google']);
  });

  it('the day it was saved still counts, not the day of the tap: saved at 23:30, tapped after midnight → the form', async () => {
    now = Date.parse('2026-12-30T22:30:00Z'); // 23:30 in Lagos
    await save('example@gmail.com');
    now = Date.parse('2026-12-30T23:10:00Z'); // 00:10 on the 31st
    fireEvent.click(screen.getByRole('link', { name: 'Get a code by email' }));
    cleanup();
    join();
    expect(await screen.findByRole('heading', { level: 1, name: 'What do you want to change in 2027?' })).toBeTruthy();
  });

  it('another season written over it forgets the saved place', () => {
    keepJoinIntent('2027', NIGHT, true, true);
    keepJoinIntent('2028', NIGHT);
    expect(JSON.parse(window.localStorage.getItem('wmt.join-intent')!)).toEqual({ season: '2028', at: NIGHT });
  });

  it('a wish to join with no place saved (from "Save my place" in the app) still opens the form', async () => {
    window.localStorage.setItem('wmt.join-intent', JSON.stringify({ season: '2027', at: NIGHT }));
    join();
    expect(await screen.findByRole('heading', { level: 1, name: 'What do you want to change in 2027?' })).toBeTruthy();
  });
});

it('SIGNUP-NEXT: one mailbox, another account: the words say what to do', () => {
  expect(JOIN_DIRECT_WHY.other_account).toBe('This Gmail address has already joined WMT, spelled another way. Sign out, then sign in with the email you joined with.');
});
