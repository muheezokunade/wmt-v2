// INVITE-1: Invite a friend: the You row only where it's on, her link (made on first visit), the rule and her friends;
// the code she arrived with goes to join_space at her first join; the admin list is read-only.
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';
import { joinSpace } from '../../lib/spaces';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('../../lib/supabase', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/supabase')>();
  return { ...real, supabase: () => ({ rpc, from: () => ({ select: () => ({ order: () => Promise.resolve({ data: [], error: null }) }) }) }) };
});
afterEach(() => { rpc.mockReset(); window.localStorage.clear(); vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
// INVITE-CLOCK (Reviewer, 26 Dec): the page's words and its first guess change on the opening day (lib/joinOpen.ts,
// 26 December in Lagos), so each test that depends on it sets the clock instead of reading today's.
const atLagos = (iso: string) => vi.useFakeTimers({ now: new Date(iso), toFake: ['Date'] });
const BEFORE_OPENING = '2026-12-25T11:00:00Z'; // 12:00 on 25 December in Lagos
const AFTER_OPENING = '2026-12-27T11:00:00Z';

type Friends = { on: boolean; code: string | null; reward: number; friends: Array<{ first_name: string; status: string; joined_at: string; rewarded_at: string | null }> };
function answers(friends: Friends, extra: Record<string, unknown> = {}) {
  rpc.mockImplementation((name: string) => Promise.resolve({
    data: name === 'my_friend_invites' ? friends
      : name === 'my_day' ? { stats: { xp: 0, coins: 0, streak: 0, best_streak: 0 }, week: { on_track: 0, closed: 0 }, tasks: [] }
      : name in extra ? extra[name] : null,
    error: null,
  }));
}
const said = (name: string) => rpc.mock.calls.filter(([n]) => n === name).map(([, args]) => args as unknown);
const ON: Friends = {
  on: true, code: 'K7MQ2RXA', reward: 50,
  friends: [
    { first_name: 'Amina', status: 'paid', joined_at: '2026-12-02T09:00:00Z', rewarded_at: '2026-12-12T10:00:00Z' },
    { first_name: 'Tunde', status: 'joined', joined_at: '2026-12-15T09:00:00Z', rewarded_at: null },
  ],
};

describe('INVITE-1: Invite a friend', () => {
  it('INVITE-1: You shows the row only where the Space has invites on', async () => {
    answers({ ...ON, on: true });
    renderApp('/you');
    expect((await screen.findByRole('link', { name: /^Invite a friend/ })).getAttribute('href')).toBe('/you/invite');
  });

  it('INVITE-1: no row where invites are off', async () => {
    answers({ ...ON, on: false });
    renderApp('/you');
    await screen.findByRole('link', { name: /^Medals and certificates/ });
    await waitFor(() => expect(said('my_friend_invites')).toHaveLength(1));
    expect(screen.queryByRole('link', { name: /^Invite a friend/ })).toBeNull();
  });

  it('INVITE-1: her link, the rule, and her friends by first name and status', async () => {
    answers(ON);
    renderApp('/you/invite');
    expect((await screen.findByTestId('friend-link')).textContent).toMatch(/\/join\/2027\?friend=K7MQ2RXA$/);
    expect(screen.getByRole('region', { name: 'FOR EACH FRIEND' }).textContent).toContain('50 coins');
    expect(screen.getByText(/get 50 coins once, after their first payment/)).toBeTruthy();
    // M-45: WhatsApp first, with a message ready to send.
    const whatsapp = new URL(screen.getByRole('link', { name: 'Share on WhatsApp' }).getAttribute('href') as string);
    expect(whatsapp.host).toBe('wa.me');
    expect(whatsapp.searchParams.get('text')).toMatch(/^Join me on We Move Tomorrow: http.*\/join\/2027\?friend=K7MQ2RXA$/);
    const list = screen.getByRole('heading', { name: 'Invited friends' }).nextElementSibling as HTMLElement;
    expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'AminaJoined 2 DecPaid +50', 'TundeJoined 15 DecJoined, in their trial',
    ]);
    expect(said('my_friend_link')).toHaveLength(0);
  });

  it('JOIN-SWITCH: until sign-ups open, there is no link to send, and it says when there will be', async () => {
    atLagos(BEFORE_OPENING);
    vi.stubEnv('VITE_SUPABASE_URL', 'https://db.example.test'); vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'k');
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(false)));
    answers({ ...ON, code: null });
    renderApp('/you/invite');
    expect(await screen.findByText('Sign-ups open on 26 December. Your link will be here then.')).toBeTruthy();
    expect(screen.queryByTestId('friend-link')).toBeNull();
    expect(screen.queryByRole('button', { name: /Copy link|Share your link/ })).toBeNull();
    expect(screen.getByText('Amina')).toBeTruthy();
    expect(said('my_friend_link')).toHaveLength(0);
  });

  it('JOIN-SWITCH: from the opening day, still closed: "very soon", and the link goes once the answer comes', async () => {
    atLagos(AFTER_OPENING);
    vi.stubEnv('VITE_SUPABASE_URL', 'https://db.example.test'); vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'k');
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(false)));
    answers({ ...ON, code: null });
    renderApp('/you/invite');
    expect(await screen.findByText('Sign-ups open very soon. Your link will be here then.')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('friend-link')).toBeNull());
    expect(screen.queryByRole('button', { name: /Copy link|Share your link/ })).toBeNull();
  });

  it('INVITE-1: her code is made the first time she opens the page, then copied', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    answers({ ...ON, code: null, friends: [] }, { my_friend_link: 'P3W9ZQ2B' });
    renderApp('/you/invite');
    expect((await screen.findByTestId('friend-link')).textContent).toMatch(/friend=P3W9ZQ2B$/);
    expect(said('my_friend_link')).toEqual([{ p_space: TEST_SPACE.id }]);
    expect(screen.getByText(/No one yet/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Copy link' }));
    expect(writeText).toHaveBeenCalledWith(expect.stringMatching(/\/join\/2027\?friend=P3W9ZQ2B$/));
    expect((await screen.findByRole('status')).textContent).toContain('Copied');
  });

  it('INVITE-1: the code she arrived with goes to join_space once, then is forgotten', async () => {
    rpc.mockResolvedValue({ data: TEST_SPACE.id, error: null });
    const { keepFriendCode, readFriendCode } = await import('../../lib/friendCode');
    keepFriendCode('?friend=k7mq2rxa');
    await joinSpace('invite-code');
    expect(said('join_space')).toEqual([{ p_code: 'invite-code', p_friend: 'K7MQ2RXA' }]);
    expect(readFriendCode()).toBeNull();
    await joinSpace('invite-code');
    expect(said('join_space')[1]).toEqual({ p_code: 'invite-code' });
  });

  it('INVITE-1: admins see who brought whom; read-only', async () => {
    answers(ON, { admin_friend_invites: {
      reward: 50,
      invites: [{ id: 'i1', inviter: 'Muheez', friend: 'Amina', status: 'paid', joined_at: '2026-12-02T09:00:00Z', rewarded_at: null, refunded_at: null, coins: 50 }],
      registrations: [{ first_name: 'Bola', season: '2027', created_at: '2026-12-18T09:00:00Z', inviter: 'Muheez' }],
    } });
    renderApp('/admin/invites', { spaces: [{ ...TEST_SPACE, role: 'owner' }] });
    expect(await screen.findByText(/Invited by Muheez · joined 2 Dec/)).toBeTruthy();
    expect(screen.getByText('Paid · +50 coins')).toBeTruthy();
    expect(screen.getByText(/Invited by Muheez · signed up for 2027 on 18 Dec/)).toBeTruthy();
    // P-46: short headings, and each status in its own colour.
    expect(screen.getByRole('heading', { name: 'Joined with an invite link' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Website sign-ups with an invite' })).toBeTruthy();
    expect(screen.getByText('Paid · +50 coins').className).toMatch(/paid/);
    expect(screen.queryByRole('button', { name: /award|give|coins/i })).toBeNull();
    expect(TEST_USER.id).toBeTruthy();
  });
});
