import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { planWords, type PlatformSpace } from '../../lib/platform';
import { flushTicks, queueTick } from '../../lib/ticks';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('../../lib/supabase', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/supabase')>();
  return { ...real, supabase: () => ({ rpc }) };
});
vi.mock('../../lib/auth', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/auth')>();
  return { ...real, assuranceLevel: vi.fn(() => Promise.resolve('aal2')) };
});
afterEach(() => { rpc.mockReset(); window.localStorage.clear(); });

const space = (id: string, extra: Partial<PlatformSpace> = {}): PlatformSpace => ({
  id, name: `Sample ${id}`, slug: id, status: 'active', created_at: '2026-12-01T09:00:00Z', paused_at: null, is_wmt: false, owner: { first_name: 'Amina', email: 'a@example.test' },
  members: 3, active_week: 2, paying: 0, deciding: 0, notice_days: 30, charging: 'off', fee_kobo: 0, asked_fee_kobo: null, asked_trial_days: null, plan: null, last: null, ...extra,
});
function answers(list: PlatformSpace[] | null, calls: Record<string, (args: Record<string, unknown>) => unknown> = {}) {
  rpc.mockImplementation((name: string, args: Record<string, unknown> = {}) => {
    if (name === 'feature_enabled') return Promise.resolve({ data: list !== null && args.p_key === 'platform_console', error: null });
    if (name === 'platform_spaces') return Promise.resolve({ data: list, error: null });
    try { return Promise.resolve({ data: calls[name]?.(args) ?? null, error: null }); } catch (error) { return Promise.resolve({ data: null, error }); }
  });
}
const said = (name: string) => rpc.mock.calls.filter(([n]) => n === name).map(([, args]) => args as Record<string, unknown>);
const open = (over: Partial<typeof TEST_SPACE> = {}) => renderApp('/admin/platform', { spaces: [{ ...TEST_SPACE, role: 'owner', ...over }] });

describe('MT-05: who sees the console', () => {
  it.each([['WMT’s admin', { role: 'admin' as const }], ['another Space’s owner', { slug: 'other' }]])('not %s', async (_, over) => {
    answers([]);
    open(over);
    expect(await screen.findByText(/Only WMT’s owner/)).toBeTruthy();
    expect(said('platform_spaces')).toEqual([]);
  });
  it('closed: says so', async () => {
    answers(null);
    open();
    expect(await screen.findByText(/^All groups isn’t switched on yet\.$/)).toBeTruthy();
    expect(said('platform_spaces')).toEqual([]);
  });
});

describe('MT-05: what it does', () => {
  it('pausing says what will happen and needs a reason', async () => {
    answers([space('one')], { platform_pause_space: () => [space('one', { status: 'suspended', last: { action: 'platform.paused', reason: 'A report', at: '2026-12-17T09:00:00Z' } })] });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Pause: Sample one' }));
    const form = within(screen.getByRole('form', { name: 'Pause it: Sample one' }));
    expect(form.getByText(/Nothing is ticked, missed or charged/)).toBeTruthy();
    await userEvent.click(form.getByRole('button', { name: 'Pause it' }));
    expect(form.getByText('Say why, in a few words.')).toBeTruthy();
    expect(said('platform_pause_space')).toEqual([]);
    await userEvent.type(form.getByRole('textbox'), ' A report ');
    await userEvent.click(form.getByRole('button', { name: 'Pause it' }));
    expect(await screen.findByText('Paused')).toBeTruthy();
    expect(said('platform_pause_space')).toEqual([{ p_space: 'one', p_reason: 'A report' }]);
    expect(screen.getByRole('button', { name: 'Open it again: Sample one' })).toBeTruthy();
  });
  it('a price can be approved or turned down; WMT itself has no buttons', async () => {
    answers([space('wmt', { is_wmt: true, charging: 'allowed', fee_kobo: 500_000 }), space('two', { charging: 'waiting', asked_fee_kobo: 300_000, asked_trial_days: 7 })],
      { platform_charging: () => { throw { message: 'nothing_asked' }; } });
    open();
    expect(await screen.findByText('Free. Asking for ₦3,000 a month, 7-day trial')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Sample wmt/ })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Approve the price: Sample two' }));
    const form = within(screen.getByRole('form'));
    expect(form.getByText(/₦3,000 a month for anyone who joins, after a 7-day trial, paid into WMT’s account. The people already in it have 30 days to choose/)).toBeTruthy();
    await userEvent.type(form.getByRole('textbox'), 'Fine');
    await userEvent.click(form.getByRole('button', { name: 'Approve the price' }));
    expect((await form.findByRole('alert')).textContent).toMatch(/already been answered/);
    expect(said('platform_charging')).toEqual([{ p_space: 'two', p_reason: 'Fine', p_allow: true }]);
  });
});

describe('N-129: All groups in words', () => {
  it('says plan codes in words', () => {
    expect(planWords('exempt')).toBe('No charge (WMT’s own)');
    expect(planWords('starter · trialing')).toBe('Starter plan, on trial');
    expect(planWords('growth · past_due')).toBe('Growth plan, payment late');
  });
  it('puts a group asking for a price first, flags one with no owner, and links the summary to it', async () => {
    answers([
      space('s1', { name: 'Calm Circle', owner: { first_name: 'Sample', email: 'sample@example.test' } }),
      space('s2', { name: 'Nobody Circle', owner: null }),
      space('s3', { name: 'Asking Circle', charging: 'waiting', asked_fee_kobo: 300_000 }),
    ]);
    open();
    const items = await screen.findAllByRole('listitem');
    expect(items.map((li) => li.querySelector('h2')?.textContent)).toEqual(['Asking Circle', 'Nobody Circle', 'Calm Circle']);
    expect(within(items[0]!).getByText('Asking for a price')).toBeTruthy();
    expect(within(items[1]!).getByText('No owner: nobody is in charge of this group')).toBeTruthy();
    expect(screen.getByRole('link', { name: '1 asking for a price' }).getAttribute('href')).toBe('#group-s3');
    expect(within(items[2]!).getByText('Free to join')).toBeTruthy();
  });
});

describe('MT-05: a paused Space', () => {
  const paused = { ...TEST_SPACE, status: 'suspended' as const };
  it('shows the paused page in place of the app, with no way to tick', async () => {
    answers(null);
    renderApp('/today', { spaces: [paused] });
    expect(await screen.findByRole('heading', { name: `${TEST_SPACE.name} is paused` })).toBeTruthy();
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(said('my_day')).toEqual([]);
    expect(said('why_paused')).toEqual([]);
  });
  it('tells its owner why, and offers the other Space she’s in', async () => {
    answers(null, { why_paused: () => 'Checking a report' });
    renderApp('/you', { spaces: [{ ...paused, role: 'owner' }, { id: 's2', slug: 's2', name: 'Second', role: 'member' }] });
    expect(await screen.findByText(/WMT paused your group\. The reason: Checking a report/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open Second' })).toBeTruthy();
  });
  it('a tick sent to it is dropped, so it can’t hold up ticks for her other Spaces', async () => {
    answers(null, { set_task_done: (args) => { if (args.p_task === 'in-paused') throw { message: 'space_paused' }; return {}; } });
    const day = new Date().toISOString().slice(0, 10);
    queueTick({ userId: TEST_USER.id, taskId: 'in-paused', day, done: true });
    queueTick({ userId: TEST_USER.id, taskId: 'in-open', day, done: true });
    const result = await flushTicks(TEST_USER.id);
    await waitFor(() => expect(result).toMatchObject({ sent: 1, offline: false }));
    expect(result.refused.map((r) => r.reason)).toEqual(['space_paused']);
  });
});
