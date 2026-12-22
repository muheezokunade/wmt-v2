import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as shop from '../../lib/shop';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('../../lib/supabase', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/supabase')>();
  return { ...real, supabase: () => ({ rpc }) };
});
afterEach(() => rpc.mockReset());

const reward = (over: Partial<shop.Reward> = {}): shop.Reward =>
  ({ id: 'r1', name: 'Sample tote', description: '', coins: 1000, min_rank: 0, stock: 3, options: [], physical: true, ...over });
const open = (over: Partial<shop.OpenShop> = {}): shop.OpenShop =>
  ({ open: true, coins: 1500, rank: 1, overdue: false, used_this_month: false, next_month: '2027-05-01', rewards: [reward()], mine: [], ...over });
/** The database's answers: the shop as given, then whatever each call returns. */
function answers(state: () => shop.Shop, calls: Record<string, () => unknown> = {}) {
  rpc.mockImplementation((name: string) => {
    try {
      if (name === 'coin_shop') return Promise.resolve({ data: state(), error: null });
      return Promise.resolve({ data: calls[name]?.() ?? null, error: null });
    } catch (error) { return Promise.resolve({ data: null, error }); }
  });
}
const said = (name: string) => rpc.mock.calls.filter(([n]) => n === name).map(([, args]) => args as unknown);

describe('G-05: what’s out of reach, and why', () => {
  it.each([
    ['enough coins', open(), reward(), null],
    ['exactly enough', open({ coins: 1000 }), reward(), null],
    ['one short', open({ coins: 999 }), reward(), '1 coin to go'],
    ['a higher belt', open(), reward({ min_rank: 2 }), 'Needs the Green belt'],
    ['none left', open({ coins: 0 }), reward({ stock: 0 }), 'Sold out'],
    ['already redeemed', open({ used_this_month: true }), reward(), 'Not now'],
    ['something overdue', open({ overdue: true }), reward(), 'Not now'],
  ])('%s', (_, state, r, why) => expect(shop.outOfReach(state, r)).toBe(why));
});

describe('G-05: the member’s shop', () => {
  it('closed: says so, and offers nothing', async () => {
    answers(() => ({ open: false }));
    renderApp('/you/shop');
    expect(await screen.findByText(/isn’t open yet/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Redeem/ })).toBeNull();
  });

  it('asks for a size and where to bring it, shows what’s left after, and sends the price she saw', async () => {
    const user = userEvent.setup();
    let state = open({ rewards: [reward({ options: ['Small', 'Large'] })] });
    answers(() => state, { redeem_reward: () => { state = open({ coins: 500, used_this_month: true }); return 'x1'; } });
    renderApp('/you/shop');
    await user.click(await screen.findByRole('button', { name: 'Redeem Sample tote' }));
    const sheet = within(screen.getByRole('dialog', { name: 'Sample tote' }));
    expect(sheet.getByText('Left after').nextSibling?.textContent).toBe('500');
    const go = sheet.getByRole('button', { name: 'Redeem for 1,000 coins' }) as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    await user.click(sheet.getByRole('radio', { name: 'Large' }));
    expect(go.disabled).toBe(true);
    await user.type(sheet.getByLabelText('How can we get it to you?'), ' Ikeja office ');
    expect(said('redeem_reward')).toEqual([]);
    await user.click(go);
    expect(await screen.findByText(/Asked for: Sample tote/)).toBeTruthy();
    expect(said('redeem_reward')).toEqual([{ p_reward: 'r1', p_coins: 1000, p_option: 'Large', p_delivery: 'Ikeja office' }]);
    expect(await screen.findByText(/You can again from 1 May/)).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('refused by the database: says why, keeps what she typed, and takes nothing', async () => {
    const user = userEvent.setup();
    answers(() => open(), { redeem_reward: () => { throw { message: 'sold_out' }; } });
    renderApp('/you/shop');
    await user.click(await screen.findByRole('button', { name: 'Redeem Sample tote' }));
    await user.type(screen.getByLabelText('How can we get it to you?'), 'Ikeja');
    await user.click(screen.getByRole('button', { name: 'Redeem for 1,000 coins' }));
    expect((await screen.findByText('The last one has just gone. Your coins are still yours.')).getAttribute('role')).toBe('alert');
    expect((screen.getByLabelText('How can we get it to you?') as HTMLTextAreaElement).value).toBe('Ikeja');
  });

  it('a waiting request can be cancelled, an approved one can’t', async () => {
    const user = userEvent.setup();
    const past = (id: string, reward_name: string, status: shop.RedemptionStatus): shop.Redemption => ({ id, reward_name, status, coins: 1000, option: null, delivery: null, note: null, requested_at: '2027-04-10T09:00:00Z' });
    answers(() => open({ mine: [past('a', 'Sample mat', 'requested'), past('b', 'Sample cap', 'approved')] }));
    renderApp('/you/shop');
    await user.click(await screen.findByRole('button', { name: 'Cancel Sample mat' }));
    expect(await screen.findByText('Cancelled. Your 1,000 coins are back.')).toBeTruthy();
    expect(said('cancel_redemption')).toEqual([{ p_redemption: 'a' }]);
    expect(screen.queryByRole('button', { name: 'Cancel Sample cap' })).toBeNull();
  });
});

describe('G-05: the admin’s side', () => {
  const asked = (over: Partial<shop.AdminRedemption>): shop.AdminRedemption =>
    ({ id: 'q1', user_id: 'h', first_name: 'Halimah', reward_name: 'Sample tote', coins: 1000, option: null, delivery: '5 Sample Street', status: 'requested', note: null, requested_at: '2027-04-10T09:00:00Z', ...over });
  const page = (data: Omit<shop.AdminShop, 'open'>, role: 'owner' | 'admin' | 'member' = 'admin') => {
    answers(() => ({ open: false }), { feature_enabled: () => true, decide_redemption: () => 'approved', save_shop_reward: () => 'r1' });
    const view = renderApp('/admin/shop', { spaces: [{ ...TEST_SPACE, role }] });
    view.queryClient.setQueryData(shop.adminShopKey(TEST_SPACE.id), data);
    return view;
  };

  it('approves; declines only with a reason; hands over once approved; never their own', async () => {
    const user = userEvent.setup();
    page({ rewards: [], requests: [asked({}), asked({ id: 'q2', first_name: 'Tunde', status: 'approved' }), asked({ id: 'q3', user_id: TEST_USER.id, first_name: 'Me' })] });
    const halimah = within(await screen.findByRole('region', { name: 'Halimah: Sample tote' }));
    expect(halimah.getByText('How to get it to them: 5 Sample Street')).toBeTruthy();
    expect(halimah.queryByRole('textbox')).toBeNull();
    await user.click(halimah.getByRole('button', { name: 'Approve' }));
    await user.click(halimah.getByRole('button', { name: 'Decline' }));
    const sheet = within(screen.getByRole('dialog', { name: 'Decline Halimah’s request?' }));
    expect(sheet.getByText('Halimah gets 1,000 coins back.')).toBeTruthy();
    await user.click(sheet.getByRole('button', { name: 'Decline and give back 1,000 coins' }));
    expect(sheet.getByRole('alert').textContent).toBe('Say why, so Halimah knows.');
    expect(said('decide_redemption')).toHaveLength(1);
    await user.type(sheet.getByLabelText('Why? Halimah sees this.'), 'Out of stock');
    await user.click(sheet.getByRole('button', { name: 'Decline and give back 1,000 coins' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await user.click(within(screen.getByRole('region', { name: 'Tunde: Sample tote' })).getByRole('button', { name: 'Handed over' }));
    expect(said('decide_redemption')).toEqual([
      { p_redemption: 'q1', p_action: 'approve', p_note: null }, { p_redemption: 'q1', p_action: 'decline', p_note: 'Out of stock' },
      { p_redemption: 'q2', p_action: 'handed_over', p_note: null }]);
    const mine = within(screen.getByRole('region', { name: 'Me: Sample tote' }));
    expect(mine.queryAllByRole('button')).toEqual([]);
  });

  it('N-127: an approval can carry a note, and a note left in the decline sheet never goes with it', async () => {
    const user = userEvent.setup();
    page({ rewards: [], requests: [asked({})] });
    const halimah = within(await screen.findByRole('region', { name: 'Halimah: Sample tote' }));
    await user.click(halimah.getByRole('button', { name: 'Decline' }));
    await user.type(screen.getByLabelText('Why? Halimah sees this.'), 'We ran out');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(halimah.getByRole('button', { name: 'Add a note' }));
    const note = halimah.getByLabelText('Note to Halimah (optional)') as HTMLTextAreaElement;
    expect(note.value).toBe('');
    await user.type(note, 'See you Friday');
    await user.click(halimah.getByRole('button', { name: 'Approve' }));
    expect(said('decide_redemption')).toEqual([{ p_redemption: 'q1', p_action: 'approve', p_note: 'See you Friday' }]);
  });

  it('N-120, N-127: sold out comes first, low stock stands out, and a switch hides a reward', async () => {
    const user = userEvent.setup();
    page({ requests: [], rewards: [{ ...reward({}), id: 'a', name: 'Sample mat', stock: 6, shown: true }, { ...reward({}), id: 'b', name: 'Sample cap', stock: 5, shown: true }, { ...reward({}), id: 'c', name: 'Sample tee', stock: 0, shown: true }] });
    const rows = (await screen.findAllByRole('button', { name: /^Sample/ })).map((b) => b.textContent);
    expect(rows).toEqual(['Sample tee1,000 coins · Sold out', 'Sample mat1,000 coins · 6 left', 'Sample cap1,000 coins · 5 left']);
    expect(screen.getByText('5 left').className).toMatch(/warn/);
    expect(screen.getByText('6 left').className).not.toMatch(/warn/);
    await user.click(screen.getByRole('switch', { name: 'Shown in the shop: Sample tee' }));
    expect(said('save_shop_reward')).toEqual([expect.objectContaining({ p_id: 'c', p_name: 'Sample tee', p_stock: 0, p_stock_was: 0, p_shown: false })]);
  });

  it('a new reward starts hidden, and a change sends the stock the form opened with', async () => {
    const user = userEvent.setup();
    const tote: shop.AdminReward = { ...reward({ options: ['S'] }), shown: true };
    page({ rewards: [tote], requests: [] });
    await user.click(await screen.findByRole('button', { name: 'Add a reward' }));
    const add = within(screen.getByRole('form', { name: 'Add a reward' }));
    await user.click(add.getByRole('button', { name: 'Save' }));
    expect(add.getByRole('alert').textContent).toBe('Give it a name first.');
    await user.type(add.getByLabelText('Name'), 'Sample cap');
    await user.clear(add.getByLabelText('Coins'));
    await user.type(add.getByLabelText('Coins'), '10.5');
    await user.click(add.getByRole('button', { name: 'Save' }));
    expect(add.getByRole('alert').textContent).toMatch(/whole number/);
    await user.clear(add.getByLabelText('Coins'));
    await user.type(add.getByLabelText('Coins'), '800');
    expect(add.getByText('Physical rewards usually start around 1,000 coins.')).toBeTruthy();
    await user.type(add.getByLabelText(/Sizes or colours/), 'Black, , Ivory');
    await user.click(add.getByRole('button', { name: 'Save' }));
    expect(said('save_shop_reward')[0]).toMatchObject({ p_id: null, p_name: 'Sample cap', p_coins: 800, p_stock: 0, p_stock_was: null, p_options: ['Black', 'Ivory'], p_shown: false });
  });

  it('a member can’t open it', async () => {
    page({ rewards: [], requests: [] }, 'member');
    expect(await screen.findByText(/Only the group owner and admins/)).toBeTruthy();
  });
});

describe('N-84, N-101: how coins are earned, and what she asked for', () => {
  it('lists the invite reward where the group has invites on, and calls a handed-over reward Delivered', async () => {
    answers(() => open({ mine: [{ id: 'r1', reward_name: 'Prayer mat', coins: 1200, option: null, delivery: null, status: 'handed_over', note: null, requested_at: '2026-11-12T10:00:00Z' }] }),
      { my_friend_invites: () => ({ on: true, code: null, friends: [] }) });
    renderApp('/you/shop');
    const earn = await screen.findByRole('region', { name: 'How you earn coins' });
    expect(await within(earn).findByText('A friend you invite joins and pays')).toBeTruthy();
    expect(within(earn).getByText('+50 coins')).toBeTruthy();
    expect(screen.getByText(/^Delivered · 1,200 coins/)).toBeTruthy();
  });

  it('leaves the invite reward out where invites are off', async () => {
    answers(() => open(), { my_friend_invites: () => ({ on: false }) });
    renderApp('/you/shop');
    const earn = await screen.findByRole('region', { name: 'How you earn coins' });
    expect(within(earn).getAllByRole('listitem')).toHaveLength(3);
  });
});

describe('N-09: nothing in the coin shop moves down as it loads', () => {
  it('waits to know if invites are on, so the invite line never pushes her history down', async () => {
    let answer: (value: unknown) => void = () => undefined;
    answers(() => open());
    const usual = rpc.getMockImplementation()!;
    rpc.mockImplementation((name: string) => (name === 'my_friend_invites' ? new Promise((done) => { answer = done; }) : usual(name)));
    renderApp('/you/shop');
    await screen.findByRole('button', { name: 'Redeem Sample tote' });
    expect(screen.queryByRole('region', { name: 'How you earn coins' })).toBeNull();
    answer({ data: { on: true, code: null, friends: [] }, error: null });
    expect(within(await screen.findByRole('region', { name: 'How you earn coins' })).getAllByRole('listitem')).toHaveLength(4);
  });
});

describe('SHOW-REWARDS: how coins are earned', () => {
  const stats = (coins: number) => ({ stats: { coins, xp: 0, streak: 0, best_streak: 0 } });
  const rules = () => screen.getByRole('region', { name: 'How you earn coins' });

  it('closed, with 0 coins: the balance from the day engine, and the real rules', async () => {
    answers(() => ({ open: false }), { my_day: () => stats(0) });
    renderApp('/you/shop');
    expect(await screen.findByText(/isn’t open yet/)).toBeTruthy();
    expect((await screen.findByText('Your coins')).parentElement?.textContent).toContain('0');
    expect(rules().textContent).toBe('How you earn coinsA day on track+1 coinA perfect day+3 coinsYour buddy has a perfect day+1 coin');
  });

  it('open: the rules show under the rewards; an empty shop still says no rewards yet', async () => {
    answers(() => open({ coins: 0, rank: 0, rewards: [] }));
    renderApp('/you/shop');
    expect(await screen.findByText(/No rewards yet/)).toBeTruthy();
    expect(within(rules()).getAllByRole('listitem')).toHaveLength(3);
  });
});
