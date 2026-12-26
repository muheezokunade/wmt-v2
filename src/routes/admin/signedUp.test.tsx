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
const ROWS = [row('1', 'Aisha', { invited_by: 'Maryam', stage: 'saved' }), row('2', 'Yusuf', { joined: true }), row('3', 'Halimah', { stage: 'signed_in' }),
  // UNFINISHED-SIGN-UPS: signed in without the Join form (an email, no number), and joined without finishing Welcome.
  row('4', 'Ghaliyah', { stage: 'signed_in', whatsapp: null, focus: [], season: null }), row('5', 'Ibrahim', { joined: true, stage: 'welcome' }),
  row('6', 'Ruqayyah')];

function open(role: 'owner' | 'admin' | 'member', rows: SeasonSignup[]) {
  const view = renderApp('/admin/signed-up', { spaces: [{ ...TEST_SPACE, role }] });
  view.queryClient.setQueryData(signupsKey(TEST_SPACE.id), rows);
  return view;
}

describe('ADMIN-SIGNUPS: Admin › Who signed up', () => {
  it('lists them, and finds who didn\'t finish by name or number', async () => {
    const user = userEvent.setup();
    open('owner', ROWS);
    const names = () => within(screen.getByRole('list', { name: 'Sign-ups' })).getAllByRole('listitem').map((li) => li.textContent);
    await screen.findByText(/Showing 6 of 6/);
    expect(names()[0]).toContain('aisha@example.test · +2348012345671');
    expect(names()[0]).toContain('20 Dec 2026 · invited by Maryam');
    expect(names()[1]).toContain('IN WMT');
    await user.click(screen.getByRole('button', { name: 'Didn’t finish 4' }));
    expect(names()).toHaveLength(4);
    expect(screen.getByText(/^Who stopped halfway, an hour or more ago, and where\./)).toBeTruthy();
    await user.type(screen.getByRole('searchbox'), '0801 234 5673');
    expect(names()).toHaveLength(1);
    expect(names()[0]).toContain('Halimah');
  });

  it('UNFINISHED-SIGN-UPS: says where each stopped, and the owner can WhatsApp or email them with the link', async () => {
    const user = userEvent.setup();
    open('owner', ROWS);
    await user.click(await screen.findByRole('button', { name: 'Didn’t finish 4' }));
    const list = within(screen.getByRole('list', { name: 'Sign-ups' }));
    expect(list.getByText('Place saved, never signed in')).toBeTruthy();
    expect(list.getAllByText('Signed in, never joined')).toHaveLength(2);
    expect(list.getByText('Joined, Welcome not finished')).toBeTruthy();
    // Ibrahim is in, but not finished: no IN WMT badge, the stage instead.
    expect(list.queryByText('IN WMT')).toBeNull();
    // Ghaliyah signed in without the Join form: her row says there's no number, and offers email only.
    expect(list.getByText(/ghaliyah@example\.test · no number: they didn’t use the Join form/)).toBeTruthy();
    expect(list.queryByRole('link', { name: 'WhatsApp Ghaliyah' })).toBeNull();
    const wa = list.getByRole('link', { name: 'WhatsApp Aisha' }).getAttribute('href')!;
    expect(wa.startsWith('https://wa.me/2348012345671?text=')).toBe(true);
    expect(decodeURIComponent(wa.split('text=')[1]!)).toBe('Assalaamu alaykum Aisha. This is WMT. You started signing up for 2027: you can sign in and join here, in a few minutes: https://wemovetomorrow.com/2027');
    const mail = list.getByRole('link', { name: 'Email Ibrahim' }).getAttribute('href')!;
    expect(mail.startsWith('mailto:ibrahim@example.test?subject=Your%20WMT%20sign-up&body=')).toBe(true);
    expect(decodeURIComponent(mail.split('body=')[1]!)).toMatch(/you can finish setting up here, in a few minutes: https:\/\/app\.wemovetomorrow\.com\/welcome$/);
    expect(list.getByRole('link', { name: 'Email Ghaliyah' }).getAttribute('href')).toMatch(/you%20can%20join%20here/);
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
    await screen.findByText(/Showing 6 of 6\.$/);
    expect(names()[0]).toContain('The owner has their contact details');
    expect(screen.queryByText(/@example\.test/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Export CSV' })).toBeNull();
    // UNFINISHED-SIGN-UPS: the stages, but no way to message them.
    expect(screen.getByText('Place saved, never signed in')).toBeTruthy();
    expect(screen.queryByRole('link', { name: /^(WhatsApp|Email) / })).toBeNull();
  });

  it('exports what was found, and never a formula', () => {
    expect(findSignups(ROWS, 'joined', '').map((r) => r.first_name)).toEqual(['Yusuf', 'Ibrahim']);
    expect(findSignups(ROWS, 'unfinished', '').map((r) => r.first_name)).toEqual(['Aisha', 'Halimah', 'Ghaliyah', 'Ibrahim']);
    const csv = signupsCsv([row('1', '=HYPERLINK("x")', { focus: ['Fitness', 'Study'], stage: 'saved' })]);
    expect(csv.split('\r\n')[0]).toBe('"First name","Email","WhatsApp","Wants to work on","Invited by","In WMT","Stopped at","Season","Signed up at"');
    expect(csv.split('\r\n')[1]).toBe('"\'=HYPERLINK(""x"")","=hyperlink(""x"")@example.test","+2348012345671","Fitness, Study","","no","Place saved, never signed in","2027","2026-12-20T09:00:00Z"'.replace('"=hyper', '"\'=hyper').replace('"+234', '"\'+234'));
  });
});
