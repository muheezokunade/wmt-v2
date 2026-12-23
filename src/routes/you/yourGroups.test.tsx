import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Leaving } from '../../lib/leaveSpace';
import { lastSpaceId, mySpacesKey, type MySpace } from '../../lib/spaces';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

const rpc = vi.hoisted(() => vi.fn());
const from = vi.hoisted(() => vi.fn());
vi.mock('../../lib/supabase', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/supabase')>();
  return { ...real, supabase: () => ({ rpc, from }) };
});
const assign = vi.fn();
const real = window.location;
beforeEach(() => {
  // Everything else the page reads can't be reached.
  from.mockImplementation(() => { throw new Error('Synthetic: no connection'); });
  Object.defineProperty(window, 'location', { configurable: true, value: { ...real, pathname: '/you/settings', search: '', hostname: 'localhost', origin: real.origin, href: real.href, assign } });
});
afterEach(() => { rpc.mockReset(); assign.mockReset(); window.localStorage.clear(); window.sessionStorage.clear(); Object.defineProperty(window, 'location', { configurable: true, value: real }); });

const OFF = { data: null, error: { message: 'Synthetic: no connection' } };
const OTHER: MySpace = { id: 's2', slug: 'sample-circle', name: 'Sample Circle', role: 'member', status: 'active' };
const WMT: MySpace = { ...TEST_SPACE, role: 'member' };
function answers(leaving: Leaving | (() => never), leave: () => unknown = () => null) {
  rpc.mockImplementation((name: string) => {
    if (name !== 'leaving_space' && name !== 'leave_space') return Promise.resolve(OFF);
    try { return Promise.resolve({ data: name === 'leave_space' ? leave() : typeof leaving === 'function' ? leaving() : leaving, error: null }); } catch (error) { return Promise.resolve({ data: null, error }); }
  });
}
const sent = () => rpc.mock.calls.filter(([n]) => n === 'leave_space').map(([, args]) => args as unknown);
const ask = async (name: string) => {
  await userEvent.click(await screen.findByRole('button', { name: `Leave ${name}` }));
  return within(await screen.findByRole('dialog'));
};

describe('SPACES-EXIT: leaving a group from Settings', () => {
  it('says what happens, then leaves; the group still open stays open', async () => {
    answers({ why: null, until: null });
    const view = renderApp('/you/settings', { spaces: [WMT, OTHER] });
    const sheet = await ask('Sample Circle');
    expect(await sheet.findByText('You’ll be out straight away.')).toBeTruthy();
    expect(sheet.getByText(/What you did there is kept/)).toBeTruthy();
    expect(sent()).toEqual([]);
    const refetch = vi.spyOn(view.queryClient, 'invalidateQueries');
    await userEvent.click(sheet.getByRole('button', { name: 'Leave Sample Circle' }));
    expect((await screen.findByText('You’ve left Sample Circle.')).closest('[role="status"]')).toBeTruthy();
    expect(sent()).toEqual([{ p_space: 's2', p_until: null }]);
    expect(refetch).toHaveBeenCalledWith({ queryKey: mySpacesKey(TEST_USER.id) });
    expect(assign).not.toHaveBeenCalled();
  });

  it('paid: shows the date they stay until, and sends that same date', async () => {
    answers({ why: null, until: '2027-03-20T09:00:00Z' });
    renderApp('/you/settings', { spaces: [WMT, OTHER] });
    const sheet = await ask('Sample Circle');
    expect((await sheet.findByText(/You’ve paid up to 19 March 2027/)).textContent).toContain('Nothing more is charged, and nothing is refunded.');
    await userEvent.click(sheet.getByRole('button', { name: 'Leave Sample Circle' }));
    expect(await screen.findByText('You’ll stay in Sample Circle until 19 March 2027, and then you’re out.')).toBeTruthy();
    expect(sent()).toEqual([{ p_space: 's2', p_until: '2027-03-20T09:00:00Z' }]);
  });

  it('leaving the group that’s open goes to WMT', async () => {
    answers({ why: null, until: null });
    window.localStorage.setItem('wmt.space', 's2');
    renderApp('/you/settings', { spaces: [OTHER, { ...OTHER, id: 's3', name: 'Third Circle' }, { ...WMT, slug: 'wmt' }] });
    const sheet = await ask('Sample Circle');
    await userEvent.click(await sheet.findByRole('button', { name: 'Leave Sample Circle' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/today'));
    expect(lastSpaceId()).toBe(WMT.id);
  });

  it.each([
    [{ why: 'cancel_first', until: null }, /To leave .*, cancel your membership\./],
    [{ why: 'payment_in_progress', until: null }, /still going through/],
    [{ why: 'only_group', until: null }, /your only open group/],
    [{ why: 'leaving_other', until: null }, /already leaving your other group, so you can’t leave this one too\./],
    [{ why: 'already', until: '2027-03-20T09:00:00Z', trial: false }, /already leaving\. You’re in until 19 March 2027\./],
    [{ why: 'already', until: '2027-03-20T09:00:00Z', trial: true }, /already leaving\. You’re in until 20 March 2027\./],
  ] as Array<[Leaving, RegExp]>)('when they can’t (%o), says why and offers no Leave', async (leaving, words) => {
    answers(leaving);
    renderApp('/you/settings', { spaces: [WMT, OTHER] });
    const sheet = await ask(WMT.name);
    expect(await sheet.findByText(words)).toBeTruthy();
    expect(sheet.queryByRole('button', { name: /^Leave/ })).toBeNull();
    expect(Boolean(sheet.queryByRole('link', { name: 'Go to Membership' }))).toBe(leaving.why === 'cancel_first');
  });

  it('when another group’s membership has to be cancelled first: a button opens that group', async () => {
    answers({ why: 'cancel_first', until: null });
    renderApp('/you/settings', { spaces: [WMT, OTHER] });
    const sheet = await ask('Sample Circle');
    expect(await sheet.findByRole('button', { name: 'Open Sample Circle' })).toBeTruthy();
    expect(sheet.queryByRole('link', { name: 'Go to Membership' })).toBeNull();
  });

  it('refused because the date moved: says they haven’t left, and asks again', async () => {
    let until: string | null = null;
    rpc.mockImplementation((name: string) => Promise.resolve(name === 'leaving_space' ? { data: { why: null, until }, error: null }
      : name === 'leave_space' ? { data: null, error: { message: 'date_changed' } } : OFF));
    renderApp('/you/settings', { spaces: [WMT, OTHER] });
    const sheet = await ask('Sample Circle');
    const leave = await sheet.findByRole('button', { name: 'Leave Sample Circle' });
    until = '2027-03-20T09:00:00Z';
    await userEvent.click(leave);
    expect((await sheet.findByRole('alert')).textContent).toMatch(/you haven’t left/);
    expect(await sheet.findByText(/You’ve paid up to 19 March 2027/)).toBeTruthy();
  });

  it('can’t be checked: says so, and never offers Leave on a guess', async () => {
    answers(() => { throw { message: 'Failed to fetch' }; });
    renderApp('/you/settings', { spaces: [WMT, OTHER] });
    const sheet = await ask('Sample Circle');
    expect(await sheet.findByText(/We couldn’t check your membership there/)).toBeTruthy();
    expect(sheet.queryByRole('button', { name: /^Leave/ })).toBeNull();
  });

  it('whoever runs a group isn’t offered to leave it', async () => {
    renderApp('/you/settings', { spaces: [WMT, { ...OTHER, role: 'owner' }] });
    expect(await screen.findByText('You run this group')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Leave Sample Circle' })).toBeNull();
  });
});

describe('SPACES-EXIT: switching from You', () => {
  it('the group’s name opens the list; picking another opens it', async () => {
    answers({ why: null, until: null });
    renderApp('/you', { spaces: [WMT, OTHER] });
    await userEvent.click(await screen.findByRole('button', { name: `${WMT.name}. Switch group` }));
    const sheet = within(screen.getByRole('dialog', { name: 'Your groups' }));
    expect(sheet.getByRole('button', { name: new RegExp(WMT.name) }).textContent).toContain('Open now');
    await userEvent.click(sheet.getByRole('button', { name: 'Sample Circle' }));
    expect(assign).toHaveBeenCalledWith('/today');
    expect(lastSpaceId()).toBe('s2');
  });
  it('someone in one group sees no switcher', async () => {
    renderApp('/you', { spaces: [WMT] });
    expect(await screen.findByRole('heading', { name: 'You' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Switch group/ })).toBeNull();
  });
});

describe('SPACES-EXIT: which group they are in after a move', () => {
  it('leaving the group that is open: the next group says so once', async () => {
    answers({ why: null, until: null });
    const first = renderApp('/you/settings', { spaces: [WMT, OTHER] });
    const sheet = await ask(WMT.name);
    await userEvent.click(await sheet.findByRole('button', { name: `Leave ${WMT.name}` }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/today'));
    first.unmount();

    const next = renderApp('/you', { spaces: [OTHER] });
    expect((await screen.findByText(`You’ve left ${WMT.name}.`)).closest('[role="status"]')).toBeTruthy();
    next.unmount();
    renderApp('/you', { spaces: [OTHER] });
    expect(await screen.findByRole('heading', { level: 1, name: 'You' })).toBeTruthy();
    expect(screen.queryByText(`You’ve left ${WMT.name}.`)).toBeNull();
  });

  it('only switching says nothing about leaving', async () => {
    renderApp('/you/settings', { spaces: [WMT, OTHER] });
    await userEvent.click(await screen.findByRole('button', { name: 'Switch to Sample Circle' }));
    expect(window.sessionStorage.getItem('wmt.left_group')).toBeNull();
  });
});
