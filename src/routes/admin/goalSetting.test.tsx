// GOAL-WINDOW-OWNER: the owner opens goal setting in the middle of a month. For an admin the page isn't there at all.
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ADMIN_GROUPS } from '../../lib/adminPages';
import { adminMembersKey } from '../../lib/adminMembers';
import { openingsKey } from '../../lib/goalOpening';
import type { MySpace } from '../../lib/spaces';
import { TEST_SPACE, renderApp } from '../../test/renderApp';

const db = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('../../lib/supabase', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../lib/supabase')>()), supabase: () => db }));
vi.mock('../../app/AdminMfaGate', async () => { const { Outlet } = await import('react-router-dom'); return { AdminMfaGate: () => <Outlet /> }; });

const person = (user_id: string, first_name: string, membership_status = 'active') => ({ user_id, first_name, membership_status, role: 'member', gender: 'sister', family_name: null, solo: false });
let openings: object[] = [];
function visit(path: string, role: MySpace['role']) {
  const view = renderApp(path, { spaces: [{ ...TEST_SPACE, role }] });
  view.queryClient.setQueryData(adminMembersKey(TEST_SPACE.id), [person('u1', 'Halimah'), person('u2', 'Zaynab'), person('u3', 'Hafsah', 'removed')]);
  view.queryClient.setQueryData(openingsKey(TEST_SPACE.id), openings);
  return view;
}
const calls = (fn: string) => db.rpc.mock.calls.filter(([name]) => name === fn).map(([, args]) => args as object);
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  openings = [];
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2027, 0, 12, 10, 0));
  db.rpc.mockReset().mockImplementation((name: string) => Promise.resolve({ data: name === 'goal_setting_openings' ? openings : null, error: null }));
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

it('for everyone, until a day and time', async () => {
  visit('/admin/goal-setting', 'owner');
  expect(await screen.findByText('Changes start the next day. Days already closed stay as they are.')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Day'), { target: { value: '2027-01-14' } });
  // It reaches every member: asked once, and "Not now" sends nothing.
  const ask = 'Open goal setting for everyone until Thu 14 Jan, 9:00pm?';
  press('Open');
  fireEvent.click(within(await screen.findByRole('dialog', { name: ask })).getByRole('button', { name: 'Not now' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(calls('open_goal_setting')).toEqual([]);
  press('Open');
  fireEvent.click(within(await screen.findByRole('dialog', { name: ask })).getByRole('button', { name: 'Open' }));
  expect(await screen.findByText('Open for everyone until Thu 14 Jan, 9:00pm.')).toBeTruthy();
  expect(calls('open_goal_setting')).toEqual([{ p_space: TEST_SPACE.id, p_until: new Date(2027, 0, 14, 21).toISOString(), p_user: null }]);
});

it('for one member, chosen by name; someone who left isn’t offered', async () => {
  visit('/admin/goal-setting', 'owner');
  fireEvent.click(await screen.findByRole('radio', { name: 'One member' }));
  press('Open');
  expect(screen.getByRole('alert').textContent).toBe('Choose a member first.');
  fireEvent.change(screen.getByLabelText('Find a member'), { target: { value: 'ha' } });
  expect(within(screen.getByRole('list', { name: 'Members found' })).getAllByRole('button')).toHaveLength(1);
  press(screen.getByRole('button', { name: /^Halimah/ }).textContent!);
  press('Open');
  expect(screen.queryByRole('dialog')).toBeNull();
  await waitFor(() => expect(calls('open_goal_setting')).toEqual([expect.objectContaining({ p_user: 'u1' })]));
});

it('a time that has passed, or is over 7 days ahead, isn’t sent', async () => {
  visit('/admin/goal-setting', 'owner');
  for (const day of ['2027-01-11', '2027-01-20', '']) {
    fireEvent.change(await screen.findByLabelText('Day'), { target: { value: day } });
    press('Open');
    expect(screen.getByRole('alert').textContent).toBe('Choose a time from now to 7 days ahead.');
  }
  expect(calls('open_goal_setting')).toEqual([]);
});

it('while it’s open: until when, who for, a new time, and Close now', async () => {
  openings = [
    { id: 'o1', user_id: null, first_name: null, opened_at: '', until: new Date(2027, 0, 14, 21).toISOString() },
    { id: 'o2', user_id: 'u1', first_name: 'Halimah', opened_at: '', until: new Date(2027, 0, 13, 12, 30).toISOString() },
  ];
  visit('/admin/goal-setting', 'owner');
  const everyone = await screen.findByRole('group', { name: 'Everyone' });
  expect(within(everyone).getByText('Until Thu 14 Jan, 9:00pm')).toBeTruthy();
  const one = screen.getByRole('group', { name: /^Halimah/ });
  fireEvent.click(within(one).getByRole('button', { name: 'Change the time' }));
  expect([screen.getByLabelText<HTMLInputElement>('Day').value, screen.getByLabelText<HTMLInputElement>('Time').value]).toEqual(['2027-01-13', '12:30']);
  fireEvent.change(screen.getByLabelText('Day'), { target: { value: '2027-01-15' } });
  press('Save the new time');
  await waitFor(() => expect(calls('open_goal_setting')).toEqual([{ p_space: TEST_SPACE.id, p_until: new Date(2027, 0, 15, 12, 30).toISOString(), p_user: 'u1' }]));
  await waitFor(() => expect(within(everyone).getByRole<HTMLButtonElement>('button', { name: 'Close now' }).disabled).toBe(false));
  fireEvent.click(within(everyone).getByRole('button', { name: 'Close now' }));
  expect(await screen.findByText('Closed for everyone.')).toBeTruthy();
  expect(calls('close_goal_setting')).toEqual([{ p_space: TEST_SPACE.id, p_user: null }]);
});

it('a refusal says why', async () => {
  visit('/admin/goal-setting', 'owner');
  await screen.findByLabelText('Day');
  db.rpc.mockResolvedValueOnce({ data: null, error: { message: 'bad_until', code: '22023' } });
  press('Open');
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Open' }));
  expect((await screen.findByRole('alert')).textContent).toBe('Choose a time from now to 7 days ahead.');
});

it.each(['admin', 'moderator', 'mentor', 'member'] as const)('%s: no link, and the same answer as an address that isn’t there', async (role) => {
  const nowhere = visit('/admin/nothing-here', role);
  await screen.findByRole('heading', { name: 'Page not found' });
  const same = [nowhere.container.innerHTML, document.title];
  nowhere.unmount();
  const page = visit('/admin/goal-setting', role);
  await screen.findByRole('heading', { name: 'Page not found' });
  expect([page.container.innerHTML, document.title]).toEqual(same);
  expect(calls('goal_setting_openings')).toEqual([]);
  const who = { admin: role === 'admin', owner: false, moderator: role === 'moderator', ownerSettings: false, platform: false, shop: true, wmt: true };
  expect(ADMIN_GROUPS.flatMap((g) => g.pages).filter((p) => p.show(who)).map((p) => p.to)).not.toContain('/admin/goal-setting');
});
