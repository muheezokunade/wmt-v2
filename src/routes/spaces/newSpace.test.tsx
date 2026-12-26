import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSpaceMessage, STARTING_RULES } from '../../lib/createSpace';
import { lastSpaceId } from '../../lib/spaces';
import { renderApp } from '../../test/renderApp';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('../../lib/supabase', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/supabase')>();
  return { ...real, supabase: () => ({ rpc }) };
});
afterEach(() => { rpc.mockReset(); window.localStorage.clear(); });

function answers(open: boolean, make: () => unknown = () => ({ space_id: 's9', slug: 'x', code: 'abc123', charging: 'off' })) {
  rpc.mockImplementation((name: string) => {
    if (name === 'feature_enabled') return Promise.resolve({ data: open, error: null });
    try { return Promise.resolve({ data: name === 'create_space' ? make() : null, error: null }); } catch (error) { return Promise.resolve({ data: null, error }); }
  });
}
const sent = () => rpc.mock.calls.filter(([n]) => n === 'create_space').map(([, args]) => args as Record<string, unknown>);
const next = () => screen.getByRole('button', { name: 'Next' });
const pick = (group: string, choice: string) => userEvent.click(within(screen.getByRole('group', { name: group })).getByRole('radio', { name: choice }));

describe('MT-01: who sees it', () => {
  it('closed: no way in from the "no Space" screen, and the page itself says so', async () => {
    answers(false);
    renderApp('/today', { spaces: [] });
    expect(await screen.findByRole('button', { name: 'Use a different account' })).toBeTruthy();
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('feature_enabled', { p_key: 'create_space', p_space: null }));
    expect(screen.queryByRole('button', { name: 'Start your own group' })).toBeNull();
  });
  it('closed: the page offers nothing to fill in', async () => {
    answers(false);
    renderApp('/spaces/new');
    expect(await screen.findByRole('heading', { name: 'You can’t start a group yet' })).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
  });
  it('open: someone with no Space is offered one', async () => {
    answers(true);
    const { router } = renderApp('/today', { spaces: [] });
    await userEvent.click(await screen.findByRole('button', { name: 'Start your own group' }));
    expect(router.state.location.pathname).toBe('/spaces/new');
    expect(await screen.findByRole('heading', { name: 'Name your group' })).toBeTruthy();
  });
  it('signed out: sign in first', async () => {
    answers(true);
    const { router } = renderApp('/spaces/new', { auth: { status: 'signed-out', user: null } });
    await waitFor(() => expect(router.state.location.pathname).toBe('/signin'));
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe('MT-01: the four steps', () => {
  it('needs a name, keeps every answer on the way back, and sends what was chosen', async () => {
    answers(true, () => ({ space_id: 's9', slug: 'x', code: 'abc123', charging: 'waiting' }));
    renderApp('/spaces/new');
    await screen.findByRole('heading', { name: 'Name your group' });
    expect(screen.getByRole('button', { name: 'About Group name' })).toBeTruthy();
    await userEvent.type(screen.getByLabelText('Group name'), ' a ');
    await userEvent.click(next());
    expect(screen.getByText('Give it a name of 3 to 60 letters.')).toBeTruthy();
    await userEvent.type(screen.getByLabelText('Group name'), 'b   circle');
    await userEvent.click(next());
    // WHATS-THIS (Dec-35): each rule has its short explainer, and its group keeps its own name.
    for (const about of ['A day counts when this much is done', 'The day closes at', 'After a missed day', 'Leave days each month']) {
      expect(screen.getByRole('button', { name: `About ${about}` })).toBeTruthy();
    }
    await pick('A day counts when this much is done', '70%');
    await pick('The day closes at', '10pm');
    expect(screen.queryByText(/donation/i)).toBeNull();
    await userEvent.click(screen.getByRole('switch', { name: /buddy/ }));
    await pick('Leave days each month', '2');
    await userEvent.click(next());
    await pick('Membership', 'Paid');
    await userEvent.click(next());
    expect(screen.getByText('Add a price of ₦100 or more.')).toBeTruthy();
    await userEvent.type(screen.getByLabelText('Price a month (₦)'), '2,500');
    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect((within(screen.getByRole('group', { name: 'The day closes at' })).getByRole('radio', { name: '10pm' }) as HTMLInputElement).checked).toBe(true);
    await userEvent.click(next());
    expect((screen.getByLabelText('Price a month (₦)') as HTMLInputElement).value).toBe('2500');
    await userEvent.click(next());
    await pick('How many people can use the link', '100');
    expect(sent()).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Make my group' }));
    expect(await screen.findByRole('heading', { name: 'a b circle is ready' })).toBeTruthy();
    expect(sent()).toEqual([{
      p_name: 'a b circle', p_fee_kobo: 250_000, p_trial_days: 7, p_invite_uses: 100,
      p_rules: { ...STARTING_RULES, daily_standard_pct: 70, lock_time: '22:00', miss_buddy_note: false, leave_credits_per_month: 2 },
    }]);
    expect((screen.getByLabelText('Invite link') as HTMLInputElement).value).toBe(`${window.location.origin}/invite/abc123`);
    expect(screen.getByText(/free until we approve it/)).toBeTruthy();
    expect(lastSpaceId()).toBe('s9');
  });

  it('a refusal says why and keeps the answers, so it can be tried again', async () => {
    let refuse = true;
    answers(true, () => { if (refuse) throw { message: 'too_many_spaces' }; return { space_id: 's9', slug: 'x', code: 'c', charging: 'off' }; });
    renderApp('/spaces/new');
    await userEvent.type(await screen.findByLabelText('Group name'), 'Sample Circle');
    for (let i = 0; i < 3; i++) await userEvent.click(next());
    await userEvent.click(screen.getByRole('button', { name: 'Make my group' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/already run 3 groups/);
    expect(lastSpaceId()).toBeNull();
    refuse = false;
    await userEvent.click(screen.getByRole('button', { name: 'Make my group' }));
    expect(await screen.findByRole('heading', { name: 'Sample Circle is ready' })).toBeTruthy();
    // Free: no price and no trial, whatever was looked at on the way.
    expect(sent().at(-1)).toMatchObject({ p_fee_kobo: 0, p_trial_days: 0, p_invite_uses: 30, p_rules: STARTING_RULES });
  });

  it('SPACES-EXIT: once it’s made, WMT is one tap back', async () => {
    answers(true);
    const { router } = renderApp('/spaces/new', { spaces: [{ id: 'w', slug: 'wmt', name: 'We Move Tomorrow', role: 'member', status: 'active' }] });
    await userEvent.type(await screen.findByLabelText('Group name'), 'Sample Circle');
    for (let i = 0; i < 3; i++) await userEvent.click(next());
    await userEvent.click(screen.getByRole('button', { name: 'Make my group' }));
    expect(await screen.findByRole('button', { name: 'Open Sample Circle' })).toBeTruthy();
    expect(lastSpaceId()).toBe('s9');
    await userEvent.click(await screen.findByRole('button', { name: 'Back to WMT' }));
    expect(lastSpaceId()).toBe('w');
    expect(router.state.location.pathname).toBe('/today');
  });

  it('has words for anything else', () => expect(createSpaceMessage(new TypeError('Failed to fetch'))).toMatch(/Nothing was made/));
});
