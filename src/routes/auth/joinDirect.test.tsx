// JOIN-DIRECT (#27, Reviewer 22 Dec): at launch a newcomer joins WMT from the app, with no invite link. Signed in and in no
// group: "Join WMT 2027" while sign-ups are open, and straight in if she tapped "Open the app" after saving her place.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as auth from '../../lib/auth';
import * as joinDirect from '../../lib/joinDirect';
import * as joinOpen from '../../lib/joinOpen';
import * as createSpace from '../../lib/createSpace';
import { setNext } from '../../app/next';
import { JoinSeason } from '../website/JoinSeason';
import { TEST_SPACE, renderApp } from '../../test/renderApp';

vi.mock('../../lib/auth', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/auth')>();
  return { ...real, signOut: vi.fn(), sendCode: vi.fn(), verifyCode: vi.fn(), signInWithGoogle: vi.fn() };
});
vi.mock('../../lib/joinDirect', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/joinDirect')>();
  return { ...real, joinOpenSeason: vi.fn() };
});
const signedOut: auth.AuthState = { status: 'signed-out', user: null };
let open = true;
beforeEach(() => {
  open = true;
  vi.spyOn(joinOpen, 'useJoinOpen').mockImplementation(() => ({ open, known: true, closed: !open }));
});
afterEach(() => { vi.clearAllMocks(); vi.restoreAllMocks(); window.localStorage.clear(); window.sessionStorage.clear(); });

describe('JOIN-DIRECT: signed in, in no group', () => {
  it('while sign-ups are open: one main button, Join WMT 2027, which joins and opens the app', async () => {
    const user = userEvent.setup();
    vi.mocked(joinDirect.joinOpenSeason).mockResolvedValue(TEST_SPACE.id);
    const view = renderApp('/today', { spaces: [] });
    expect(await screen.findByRole('heading', { name: "You're signed in" })).toBeTruthy();
    expect(screen.queryByText(/Space/)).toBeNull();
    expect(joinDirect.joinOpenSeason).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Join WMT 2027' }));
    expect(joinDirect.joinOpenSeason).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/today'));
  });

  // UNFINISHED-SIGN-UPS (Reviewer, #830 11:12): the owner's message sends a saved place to /signin. On a new phone the wish
  // to join isn't kept, so she lands here: one clear "Join WMT 2027", and joining uses her place, never the form again.
  it('a saved place, signed in on a new phone from the owner\'s message: one "Join WMT 2027", and never the form', async () => {
    const user = userEvent.setup();
    vi.mocked(joinDirect.joinOpenSeason).mockResolvedValue(TEST_SPACE.id);
    expect(joinDirect.readJoinIntent()).toBeNull();
    const view = renderApp('/today', { spaces: [] });
    await screen.findByRole('heading', { name: "You're signed in" });
    expect(screen.getAllByRole('button', { name: /Join WMT 2027/ })).toHaveLength(1);
    expect(screen.queryByRole('link', { name: 'Save my place' })).toBeNull();
    expect(joinDirect.joinOpenSeason).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Join WMT 2027' }));
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/today'));
    expect(joinDirect.joinOpenSeason).toHaveBeenCalledTimes(1);
    expect(screen.queryByLabelText('Email')).toBeNull();
  });

  it('after "Open the app" on the Join page: joined with no other step', async () => {
    vi.mocked(joinDirect.joinOpenSeason).mockResolvedValue(TEST_SPACE.id);
    joinDirect.keepJoinIntent();
    renderApp('/today', { spaces: [] });
    await waitFor(() => expect(joinDirect.joinOpenSeason).toHaveBeenCalledTimes(1));
  });

  // FIRST-MINUTES (#27, 23 Dec): she saw the "Join WMT 2027" choice, then "Joining…", then an empty Today, on the way in.
  it('after "Open the app": joining from the first moment, before anyone has said whether sign-ups are open', async () => {
    vi.mocked(joinOpen.useJoinOpen).mockImplementation(() => ({ open: false, known: false, closed: false }));
    vi.mocked(joinDirect.joinOpenSeason).mockReturnValue(new Promise(() => {}));
    joinDirect.keepJoinIntent();
    renderApp('/today', { spaces: [] });
    expect(((await screen.findByRole('button', { name: 'Joining…' })) as HTMLButtonElement).disabled).toBe(true);
    expect(joinDirect.joinOpenSeason).toHaveBeenCalledTimes(1);
  });

  it('after "Open the app", with sign-ups closed after all: says when they open, not that something failed', async () => {
    open = false;
    joinDirect.keepJoinIntent();
    renderApp('/today', { spaces: [] });
    expect(await screen.findByText(/Sign-ups for WMT 2027 open/)).toBeTruthy();
    expect(joinDirect.joinOpenSeason).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('an invite link she opened wins: no join from here', async () => {
    joinDirect.keepJoinIntent();
    setNext('/invite/abc123');
    renderApp('/today', { spaces: [] });
    await screen.findByRole('heading', { name: "You're signed in" });
    expect(joinDirect.joinOpenSeason).not.toHaveBeenCalled();
  });

  it('NO-MEMBERSHIP: no place saved, Join opens the form with her email, with no refusal in between', async () => {
    const user = userEvent.setup();
    vi.mocked(joinDirect.joinOpenSeason).mockRejectedValue(new joinDirect.JoinDirectError('place_needed'));
    const view = renderApp('/today', { spaces: [] });
    await user.click(await screen.findByRole('button', { name: 'Join WMT 2027' }));
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/join/2027'));
    expect(joinDirect.joinOpenSeason).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/No place is saved/)).toBeNull();
    expect(joinDirect.readJoinIntent()).toBe('2027');
    // The email goes to the form through this tab's storage, never the address bar.
    expect(view.router.state.location.search).toBe('');
    // LIFE-FIRST: what they want to change first; the email is waiting on the details step.
    await user.click(await screen.findByRole('checkbox', { name: 'Study' }));
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(((await screen.findByLabelText('Email')) as HTMLInputElement).value).toBe('amina@example.test');
  });

  it('NO-MEMBERSHIP: from the Join page with no saved place, she is told, as before, and the button saves it first', async () => {
    vi.mocked(joinDirect.joinOpenSeason).mockRejectedValue(new joinDirect.JoinDirectError('place_needed'));
    joinDirect.keepJoinIntent();
    renderApp('/today', { spaces: [] });
    // #750 UX pass: it opens with the point, the email she is signed in with on its own line, then what to do.
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(
      'No place is saved foramina@example.testSave your place with this email. It takes a minute, and your family needs your WhatsApp number.');
    expect(alert.querySelector('strong')?.textContent).toBe('amina@example.test');
    expect(screen.queryByText(/There’s no active WMT membership/)).toBeNull();
    const save = screen.getByRole('link', { name: 'Save my place' });
    expect(save.getAttribute('href')).toBe('/join/2027');
    expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull();
    fireEvent.click(save);
    expect(joinDirect.readJoinIntent()).toBe('2027');
    expect(window.sessionStorage.getItem('wmt.join-email')).toBe('amina@example.test');
  });

  it('"Save my place" from No space forgets a place saved on this phone, so the Join page opens the form (Reviewer 14:59, 1)', async () => {
    vi.mocked(joinDirect.joinOpenSeason).mockRejectedValue(new joinDirect.JoinDirectError('place_needed'));
    joinDirect.keepJoinIntent('2027', Date.now(), true, false);
    renderApp('/today', { spaces: [] });
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('link', { name: 'Save my place' }));
    expect(joinDirect.readJoinIntent()).toBe('2027');
    expect(joinDirect.savedPlace()).toBeNull();
  });

  it('saved it with another email: "Use a different account" signs out and keeps the wish to join', async () => {
    const user = userEvent.setup();
    vi.mocked(joinDirect.joinOpenSeason).mockRejectedValue(new joinDirect.JoinDirectError('place_needed'));
    joinDirect.keepJoinIntent();
    renderApp('/today', { spaces: [] });
    await screen.findByRole('alert');
    await user.click(screen.getByRole('button', { name: 'Use a different account' }));
    await waitFor(() => expect(auth.signOut).toHaveBeenCalledTimes(1));
    expect(joinDirect.readJoinIntent()).toBe('2027');
    expect(window.sessionStorage.getItem('wmt.join-email')).toBeNull();
  });

  it('while sign-ups are closed: says when they open, and no join button', async () => {
    open = false;
    joinDirect.keepJoinIntent();
    renderApp('/today', { spaces: [] });
    expect(await screen.findByText(/Sign-ups for WMT 2027 open/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Join WMT 2027' })).toBeNull();
    expect(joinDirect.joinOpenSeason).not.toHaveBeenCalled();
  });
});

describe('NO-MEMBERSHIP (Reviewer, #830 25 Dec): signed in with no membership', () => {
  const OPEN = 'Already a member? Sign in with the email you used before. New here, or never had a membership? Join WMT 2027. If you were sent an invite link, open that instead.';
  const buttons = () => screen.getAllByRole('button').map((b) => b.textContent);

  it('while sign-ups are open: which email has none, what to do, then Join WMT 2027 and Use a different account', async () => {
    renderApp('/today', { spaces: [] });
    const lead = await screen.findByText((_, el) => el?.tagName === 'P' && el.textContent === 'There’s no active WMT membership with amina@example.test.');
    expect(lead.querySelector('strong')?.textContent).toBe('amina@example.test');
    expect(screen.getByText(OPEN)).toBeTruthy();
    expect(screen.queryByText(/^Signed in as/)).toBeNull();
    expect(buttons()).toEqual(['Join WMT 2027', 'Use a different account']);
  });

  it('while sign-ups are closed: the same two sentences with when they open, no Join button', async () => {
    open = false;
    renderApp('/today', { spaces: [] });
    await screen.findByText((_, el) => el?.tagName === 'P' && el.textContent === 'There’s no active WMT membership with amina@example.test.');
    expect(screen.getByText(/^Already a member\? Sign in with the email you used before\. Sign-ups for WMT 2027 open .+\. If you were sent an invite link, open it to join now\.$/)).toBeTruthy();
    expect(buttons()).toEqual(['Use a different account']);
  });

  it('"Use a different account" signs out (as "Sign out" did), and keeps no wish to join', async () => {
    const user = userEvent.setup();
    renderApp('/today', { spaces: [] });
    await user.click(await screen.findByRole('button', { name: 'Use a different account' }));
    await waitFor(() => expect(auth.signOut).toHaveBeenCalledTimes(1));
    expect(joinDirect.readJoinIntent()).toBeNull();
  });

  it('a saved place: Join joins at once', async () => {
    const user = userEvent.setup();
    vi.mocked(joinDirect.joinOpenSeason).mockResolvedValue(TEST_SPACE.id);
    const view = renderApp('/today', { spaces: [] });
    await user.click(await screen.findByRole('button', { name: 'Join WMT 2027' }));
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/today'));
    expect(joinDirect.readJoinIntent()).toBeNull();
  });

  it('an invite waiting: the same words, which point to it, and nothing joins by itself', async () => {
    setNext('/invite/abc123');
    renderApp('/today', { spaces: [] });
    expect(await screen.findByText(OPEN)).toBeTruthy();
    expect(joinDirect.joinOpenSeason).not.toHaveBeenCalled();
  });

  it.each([['removed', 'You can’t rejoin this group.'], ['deactivated', 'Your membership is on hold.'], ['deletion_requested', 'This account is being deleted'], ['season_unavailable', 'Sign-ups aren’t open right now.']] as const)(
    'a %s account keeps its own words', async (reason, words) => {
      const user = userEvent.setup();
      vi.mocked(joinDirect.joinOpenSeason).mockRejectedValue(new joinDirect.JoinDirectError(reason));
      const view = renderApp('/today', { spaces: [] });
      await user.click(await screen.findByRole('button', { name: 'Join WMT 2027' }));
      expect((await screen.findByRole('alert')).textContent).toContain(words);
      expect(view.router.state.location.pathname).toBe('/today');
      // Refused: the first sentence and the reason, and nothing above it that says to join.
      expect(screen.getByText((_, el) => el?.tagName === 'P' && el.textContent === 'There’s no active WMT membership with amina@example.test.')).toBeTruthy();
      expect(screen.queryByText(/^Already a member\?/)).toBeNull();
      // Trying again won't change removed or switched off: no Join button under it. Closed sign-ups can change.
      expect(buttons()).toEqual(reason === 'season_unavailable' ? ['Join WMT 2027', 'Use a different account'] : ['Use a different account']);
    });

  it('a dropped connection is not a refusal: what to do stays', async () => {
    const user = userEvent.setup();
    vi.mocked(joinDirect.joinOpenSeason).mockRejectedValue(new joinDirect.JoinDirectError('network'));
    renderApp('/today', { spaces: [] });
    await user.click(await screen.findByRole('button', { name: 'Join WMT 2027' }));
    expect((await screen.findByRole('alert')).textContent).toContain('You seem to be offline.');
    expect(screen.getByText(OPEN)).toBeTruthy();
  });

  it('someone who may start a group still can, after the two buttons', async () => {
    vi.spyOn(createSpace, 'useCanCreateSpace').mockReturnValue({ data: true } as never);
    renderApp('/today', { spaces: [] });
    await screen.findByRole('button', { name: 'Start your own group' });
    expect(buttons()).toEqual(['Join WMT 2027', 'Use a different account', 'Start your own group']);
  });
});

describe('JOIN-DIRECT: sign-in and the saved place', () => {
  it('"Save my place" from the app: the form starts with her email, once', async () => {
    joinDirect.keepJoinEmail('amina@example.test');
    const view = render(<MemoryRouter initialEntries={['/join/2027']}><Routes><Route path="/join/:season" element={<JoinSeason />} /></Routes></MemoryRouter>);
    // LIFE-FIRST: the details are the second step.
    const toDetails = async () => {
      fireEvent.click(await screen.findByRole('checkbox', { name: 'Study' }));
      fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    };
    await toDetails();
    expect((await screen.findByLabelText('Email') as HTMLInputElement).value).toBe('amina@example.test');
    expect(window.sessionStorage.getItem('wmt.join-email')).toBeNull();
    view.unmount();
    render(<MemoryRouter initialEntries={['/join/2027']}><Routes><Route path="/join/:season" element={<JoinSeason />} /></Routes></MemoryRouter>);
    await toDetails();
    expect((await screen.findByLabelText('Email') as HTMLInputElement).value).toBe('');
  });

  it('sign-in, when she came to join: says so, Google first', async () => {
    joinDirect.keepJoinIntent();
    renderApp('/signin', { auth: signedOut });
    expect(await screen.findByRole('heading', { name: 'Join WMT 2027' })).toBeTruthy();
    const buttons = screen.getAllByRole('button').map((b) => b.textContent);
    expect(buttons.indexOf('Continue with Google')).toBeLessThan(buttons.indexOf('Send me a code'));
  });

  it('"Your place is saved" (a Gmail address; SIGNUP-NEXT puts the code first for any other): Google first and biggest, straight from there, or a code by email; the wish to join is kept', async () => {
    const google = vi.mocked(auth.signInWithGoogle).mockResolvedValue();
    vi.stubEnv('VITE_WEBSITE_REGISTRATION_URL', 'https://registration.example.test');
    vi.stubGlobal('fetch', async () => Response.json({ ok: true }));
    render(<MemoryRouter initialEntries={['/join/2027']}><Routes><Route path="/join/:season" element={<JoinSeason />} /></Routes></MemoryRouter>);
    // LIFE-FIRST: what they want to change first, their details second.
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Study' }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    fireEvent.change(await screen.findByLabelText('First name'), { target: { value: 'Example' } });
    fireEvent.change(screen.getByLabelText('WhatsApp number'), { target: { value: '0801 234 5678' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'example@gmail.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save my place' }));
    await screen.findByRole('heading', { level: 1, name: 'Your place is saved' });
    expect(screen.getByText('example@gmail.com')).toBeTruthy();
    const byCode = screen.getByRole('link', { name: 'Get a code by email' });
    expect(byCode.getAttribute('href')).toBe('/today');
    const first = screen.getByRole('button', { name: 'Continue with Google' });
    expect(first.compareDocumentPosition(byCode) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(byCode);
    expect(joinDirect.readJoinIntent()).toBe('2027');
    joinDirect.clearJoinIntent();
    fireEvent.click(first);
    expect(google).toHaveBeenCalledWith('example@gmail.com');
    expect(joinDirect.readJoinIntent()).toBe('2027');
    expect(joinDirect.readPlaceEmail()).toBe('example@gmail.com');
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
});


// WRONG-EMAIL (Muheez, 29 Dec): "They should get in or see a clear message, and never end up with two accounts."
describe('WRONG-EMAIL: the place is saved with one email, and Google comes back with another', () => {
  const as = (email: string) => ({ status: 'signed-in', user: { id: 'u-1', email } }) as unknown as auth.AuthState;
  const wrong = (place: string) => {
    joinDirect.keepJoinIntent();
    if (place) joinDirect.keepPlaceEmail(place);
    vi.mocked(joinDirect.joinOpenSeason).mockRejectedValue(new joinDirect.JoinDirectError('place_needed'));
    renderApp('/today', { auth: as('other@gmail.com'), spaces: [] });
  };

  it('names both, and the main button goes back to Google on the one with the place; nothing is joined or saved', async () => {
    vi.mocked(auth.signOut).mockResolvedValue();
    vi.mocked(auth.signInWithGoogle).mockResolvedValue();
    wrong('amina@gmail.com');
    const said = await screen.findByRole('alert');
    expect(said.textContent).toContain('Your place is saved withamina@gmail.com');
    expect(said.textContent).toContain('You signed in withother@gmail.com');
    expect(screen.queryByRole('link', { name: 'Save my place' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Sign in with the first one' }));
    await waitFor(() => expect(auth.signInWithGoogle).toHaveBeenCalledWith('amina@gmail.com'));
    expect(auth.signOut).toHaveBeenCalledTimes(1);
    expect(joinDirect.readJoinIntent()).toBe('2027');
    expect(joinDirect.joinOpenSeason).toHaveBeenCalledTimes(1);
  });

  it('the email had a typo: the form opens with the one she is signed in with', async () => {
    wrong('amina@gmial.con');
    fireEvent.click(await screen.findByRole('link', { name: 'That email was a mistake' }));
    expect(joinDirect.readJoinEmail()).toBe('other@gmail.com');
  });

  it('Gmail’s dots: the same mailbox spelled another way is never called another email, so nobody goes round in a circle', async () => {
    wrong('ot.her@googlemail.com');
    expect((await screen.findByRole('alert')).textContent).toContain('No place is saved forother@gmail.com');
    fireEvent.click(screen.getByRole('link', { name: 'Save my place' }));
    expect(joinDirect.readJoinEmail()).toBe('other@gmail.com');
  });

  it('inside Instagram: the main button goes to the sign-in page, never to Google, which refuses there', async () => {
    vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Linux; Android 14; SM-A546E; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36 Instagram 361.0.0.46.88 Android');
    vi.mocked(auth.signOut).mockResolvedValue();
    const google = vi.mocked(auth.signInWithGoogle);
    google.mockClear();
    wrong('amina@gmail.com');
    fireEvent.click(await screen.findByRole('button', { name: 'Sign in with the first one' }));
    await waitFor(() => expect(auth.signOut).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByRole('button', { name: 'One moment…' })).toBeNull());
    expect(google).not.toHaveBeenCalled();
  });

  it('nothing kept about a place (another phone): the message as before', async () => {
    wrong('');
    expect((await screen.findByRole('alert')).textContent).toContain('No place is saved for');
    expect(screen.getByRole('link', { name: 'Save my place' })).toBeTruthy();
  });
});

// OPEN-OUTSIDE (Muheez, 29 Dec): Google refuses inside Instagram's own browser.
describe('OPEN-OUTSIDE: in another app’s browser', () => {
  const inside = (agent: string) => vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(agent);
  const INSTAGRAM_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22C152 Instagram 361.0.0.35.82';
  const INSTAGRAM_ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-A546E; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36 Instagram 361.0.0.46.88 Android';

  it('sign-in: no Google button, how to open Chrome or Safari instead, and the code by email still there', async () => {
    inside(INSTAGRAM_IPHONE);
    renderApp('/signin', { auth: signedOut });
    expect(await screen.findByText('Google sign-in doesn’t work inside Instagram.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Continue with Google' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Open in Safari' })).toBeNull();
    expect(screen.getByText('Choose “Open in external browser”')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Or copy the link' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Send me a code' })).toBeTruthy();
  });

  it('on Android there is a button that opens Chrome', async () => {
    inside(INSTAGRAM_ANDROID);
    renderApp('/signin', { auth: signedOut });
    expect((await screen.findByRole('link', { name: 'Open in Chrome' })).getAttribute('href')).toMatch(/^intent:\/\/.*\/signin#Intent;.*package=com\.android\.chrome/);
  });

  it('the Join page says it before anything is filled in', async () => {
    inside(INSTAGRAM_ANDROID);
    render(<MemoryRouter initialEntries={['/join/2027']}><Routes><Route path="/join/:season" element={<JoinSeason />} /></Routes></MemoryRouter>);
    expect((await screen.findByRole('link', { name: 'Open in Chrome' })).getAttribute('href')).toContain('/join/2027#Intent');
    expect(screen.getByRole('checkbox', { name: 'Study' })).toBeTruthy();
  });

  it('the link it opens keeps the wish to join', async () => {
    window.history.replaceState({}, '', '/signin?join=2027');
    renderApp('/signin', { auth: signedOut });
    expect(await screen.findByRole('heading', { name: 'Join WMT 2027' })).toBeTruthy();
    expect(joinDirect.readJoinIntent()).toBe('2027');
    expect(screen.getByRole('button', { name: 'Continue with Google' })).toBeTruthy();
    window.history.replaceState({}, '', '/');
  });
});
