import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { findSignups, signupsCsv, signupsKey, type SeasonSignup } from '../../lib/seasonSignups';
import { TEST_SPACE, renderApp } from '../../test/renderApp';

// ADMIN-SIGNUPS (Muheez's yes, 22 Dec): admins see who signed up on the Join page.
const row = (id: string, first_name: string, more: Partial<SeasonSignup> = {}): SeasonSignup => ({
  id, season: '2027', first_name, email: `${first_name.toLowerCase()}@example.test`, whatsapp: `+234801234567${id}`, focus: ['Fitness'],
  created_at: '2026-12-20T09:00:00Z', invited_by: null, joined: false, ...more,
});
const ROWS = [row('1', 'Aisha', { invited_by: 'Maryam' }), row('2', 'Yusuf', { joined: true }), row('3', 'Halimah')];

function open(role: 'owner' | 'admin' | 'member', rows: SeasonSignup[]) {
  const view = renderApp('/admin/signed-up', { spaces: [{ ...TEST_SPACE, role }] });
  view.queryClient.setQueryData(signupsKey(TEST_SPACE.id), rows);
  return view;
}

describe('ADMIN-SIGNUPS: Admin › Who signed up', () => {
  it('lists them, and finds those not in WMT yet by name or number', async () => {
    const user = userEvent.setup();
    open('owner', ROWS);
    const names = () => within(screen.getByRole('list', { name: 'Sign-ups' })).getAllByRole('listitem').map((li) => li.textContent);
    await screen.findByText(/Showing 3 of 3/);
    expect(names()[0]).toContain('aisha@example.test · +2348012345671');
    expect(names()[0]).toContain('20 Dec 2026 · invited by Maryam');
    expect(names()[1]).toContain('IN WMT');
    await user.click(screen.getByRole('button', { name: 'Not in WMT yet 2' }));
    expect(names()).toHaveLength(2);
    expect(screen.getByText(/^This goes by email\. Someone who signed in with a different one/)).toBeTruthy();
    await user.type(screen.getByRole('searchbox'), '0801 234 5673');
    expect(names()).toHaveLength(1);
    expect(names()[0]).toContain('Halimah');
  });

  it('says so when no one has signed up, and a member can\'t open it', async () => {
    const view = open('admin', []);
    expect(await screen.findByText('No one has signed up yet.')).toBeTruthy();
    view.unmount();
    open('member', ROWS);
    expect(await screen.findByText(/Only the group's owner and admins can see who signed up/)).toBeTruthy();
    expect(screen.queryByText(/aisha@/)).toBeNull();
  });

  it('OWNER-ONLY (800000): an admin sees who signed up, without their email, number or the export', async () => {
    open('admin', ROWS.map((r) => ({ ...r, email: null, whatsapp: null })));
    const names = () => within(screen.getByRole('list', { name: 'Sign-ups' })).getAllByRole('listitem').map((li) => li.textContent);
    await screen.findByText(/Showing 3 of 3\.$/);
    expect(names()[0]).toContain('The owner has their contact details');
    expect(screen.queryByText(/@example\.test/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Export CSV' })).toBeNull();
  });

  it('exports what was found, and never a formula', () => {
    expect(findSignups(ROWS, 'joined', '').map((r) => r.first_name)).toEqual(['Yusuf']);
    const csv = signupsCsv([row('1', '=HYPERLINK("x")', { focus: ['Fitness', 'Study'] })]);
    expect(csv.split('\r\n')[1]).toBe('"\'=HYPERLINK(""x"")","=hyperlink(""x"")@example.test","+2348012345671","Fitness, Study","","no","2027","2026-12-20T09:00:00Z"'.replace('"=hyper', '"\'=hyper').replace('"+234', '"\'+234'));
  });
});
