import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ADMIN_GROUPS, adminCountsKey, adminGroupsFor, needsYou, type AdminWho } from '../../lib/adminPages';
import { adminMembersKey } from '../../lib/adminMembers';
import { spaceRulesKey } from '../../lib/onboarding';
import { TEST_SPACE, renderApp } from '../../test/renderApp';

// UX-ADMIN getting around (M-60, M-63, N-121): one list of admin pages, the laptop menu and the admin home.
const ADMIN: AdminWho = { admin: true, owner: false, moderator: false, ownerSettings: false, platform: false, shop: false, wmt: false };
const labels = (who: AdminWho) => adminGroupsFor(who).flatMap((g) => g.pages.map((p) => p.label));

describe('UX-ADMIN: the admin pages', () => {
  it('lists every admin route once, each with one name', () => {
    const all = ADMIN_GROUPS.flatMap((g) => g.pages);
    expect(new Set(all.map((p) => p.to)).size).toBe(all.length);
    expect(new Set(all.map((p) => p.label)).size).toBe(all.length);
    // M-60: Events and Invites are in it now.
    expect(all.map((p) => p.to)).toEqual(expect.arrayContaining(['/admin/events', '/admin/invites', '/admin/requests', '/admin/store']));
  });

  it('shows each person only what they can open', () => {
    expect(labels(ADMIN)).not.toContain('Shop requests');
    expect(labels(ADMIN)).not.toContain('Who signed up');
    expect(labels({ ...ADMIN, wmt: true })).not.toContain('Open or close sign-ups');
    expect(labels({ ...ADMIN, wmt: true, owner: true })).toContain('Open or close sign-ups');
    expect(labels(ADMIN)).not.toContain('Group settings');
    expect(labels({ ...ADMIN, shop: true, wmt: true, ownerSettings: true, platform: true })).toEqual(
      expect.arrayContaining(['Shop requests', 'Who signed up', 'Merch store', 'Group settings', 'All groups']));
    expect(labels({ ...ADMIN, admin: false, moderator: true })).toEqual(['Moderation queue']);
    // OWNER-ONLY (800000): money, free days and setup are the owner's.
    expect(labels(ADMIN)).not.toContain('Payments');
    expect(labels(ADMIN)).not.toContain('Free days');
    expect(labels({ ...ADMIN, owner: true })).toEqual(expect.arrayContaining(['Payments', 'Free days']));
    const events = (w: AdminWho) => adminGroupsFor(w).flatMap((g) => g.pages).find((p) => p.to === '/admin/events')?.subline;
    expect(events(ADMIN)).toBe('Set up events and see how many registered');
    expect(events({ ...ADMIN, owner: true })).toBe('Set up events and see who registered');
  });

  it('puts only what can be counted under "Needs you"', () => {
    const counts = { reports: 0, missed: 3, extensions: 5, pauses: 1, changes: 2, problems: null, shop: 4 };
    expect(needsYou(counts, ADMIN).rows.map((r) => [r.label, r.count])).toEqual([
      ['Reported posts and messages', 0], ['Voice notes and proofs to confirm', 3], ['Pauses and action changes', 3], ['Members with no family', 0],
    ]);
    expect(needsYou(counts, ADMIN).complete).toBe(false);
    expect(needsYou(counts, { ...ADMIN, shop: true }).rows.at(-1)).toEqual({ to: '/admin/shop', label: 'Shop requests', count: 4 });
    expect(needsYou(counts, { ...ADMIN, admin: false }).rows).toEqual([]);
  });

  it('#759 review: requests for more time are the owner\'s, and count only for her', () => {
    const counts = { reports: 0, missed: 0, extensions: 2, pauses: 0, changes: 0, problems: 0, shop: null };
    expect(needsYou(counts, ADMIN).rows.map((r) => r.label)).not.toContain('Requests for more time');
    expect(needsYou({ ...counts, extensions: null }, ADMIN).complete).toBe(true);
    expect(needsYou(counts, { ...ADMIN, owner: true }).rows).toContainEqual({ to: '/admin/extensions', label: 'Requests for more time', count: 2 });
    expect(needsYou({ ...counts, extensions: null }, { ...ADMIN, owner: true }).complete).toBe(false);
  });

  it('#759 review: complete only when every count it needs was read', () => {
    const all = { reports: 0, missed: 0, extensions: null, pauses: 0, changes: 0, problems: 0, shop: null };
    expect(needsYou(all, ADMIN)).toEqual({ rows: expect.any(Array), complete: true });
    expect(needsYou({ ...all, changes: null }, ADMIN).complete).toBe(false);
    expect(needsYou({ ...all, pauses: null, changes: 2 }, ADMIN).rows).toContainEqual({ to: '/admin/requests', label: 'Pauses and action changes', count: 2 });
  });
});

describe('UX-ADMIN: the admin home', () => {
  function open(counts: object, members: object[] = []) {
    const view = renderApp('/admin', { spaces: [{ ...TEST_SPACE, role: 'admin' }] });
    view.queryClient.setQueryData(adminMembersKey(TEST_SPACE.id), members);
    view.queryClient.setQueryData([...adminCountsKey(TEST_SPACE.id), false, false], counts);
    return view;
  }

  it('starts with what waits, most urgent first, then every page grouped', async () => {
    open({ reports: 0, missed: 2, extensions: null, pauses: 1, changes: 1, problems: 3, shop: null });
    const needs = await screen.findByRole('region', { name: 'Needs you' });
    const links = within(needs).getAllByRole('link').map((a) => a.textContent);
    expect(links).toEqual(['Voice notes and proofs to confirm2', 'Pauses and action changes2', 'Problems reported3']);
    expect(within(needs).getByRole('link', { name: /Pauses and action changes/ }).getAttribute('href')).toBe('/admin/requests');
    for (const group of ['People', 'Days', 'Money', 'Community', 'Setup']) expect(screen.getByRole('region', { name: group })).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Community' })).getByRole('link', { name: /Events/ }).getAttribute('href')).toBe('/admin/events');
  });

  // ADMIN-WAITING (Muheez, 24 Dec): the same count as the 9pm notice. Who can be paired now is the number; a pause and nobody to pair
  // with are said apart, and the row opens Members on "No buddy".
  it('ADMIN-WAITING: members with no buddy, with who isn\'t counted said apart', async () => {
    open({ reports: 0, missed: 0, extensions: null, pauses: 0, changes: 0, problems: 0, shop: null, noFamily: 1, noBuddy: 2, noBuddyPaused: 1, noBuddyAlone: 1 });
    const needs = await screen.findByRole('region', { name: 'Needs you' });
    const row = within(needs).getByRole('link', { name: /Members with no buddy/ });
    expect(row.textContent).toContain('2');
    expect(row.textContent).toContain('Not counted: 1 on a pause and 1 with nobody to pair with');
    expect(row.getAttribute('href')).toBe('/admin/members?show=unpaired');
    expect(within(needs).getByRole('link', { name: /Members with no family/ }).textContent).toContain('1');
  });

  it('ADMIN-WAITING: not there at zero, and a count that couldn\'t be read isn\'t "nothing waiting"', async () => {
    const calm = { reports: 0, missed: 0, extensions: null, pauses: 0, changes: 0, problems: 0, shop: null, noFamily: 0, noBuddy: 0, noBuddyPaused: 3, noBuddyAlone: 0 };
    expect(needsYou(calm, ADMIN).complete).toBe(true);
    expect(needsYou(calm, ADMIN).rows.find((r) => r.label === 'Members with no buddy')).toEqual({
      to: '/admin/members?show=unpaired', label: 'Members with no buddy', count: 0, subline: 'Not counted: 3 on a pause' });
    expect(needsYou({ ...calm, noBuddy: null }, ADMIN).complete).toBe(false);
    open(calm);
    expect(await screen.findByText(/Nothing is waiting for you here/)).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Members with no buddy/ })).toBeNull();
  });

  it('LAUNCH-EVENING: a reported post comes first, and people with no family are counted', async () => {
    const m = (id: string, more = {}) => ({ user_id: id, membership_status: 'active', status: 'on_track', role: 'member', family_id: null, buddy_id: null, ...more });
    const counts = { reports: 1, missed: 2, extensions: null, pauses: 0, changes: 0, problems: 0, shop: null };
    // Not whoever runs the group, or someone inactive.
    const members = [m('a'), m('b'), m('c', { family_id: 'f' }), m('d', { role: 'admin' }), m('e', { membership_status: 'deactivated', status: 'inactive' })];
    open(counts, members);
    const needs = await screen.findByRole('region', { name: 'Needs you' });
    expect(within(needs).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Reported posts and messages1', '/community/moderation'], ['Voice notes and proofs to confirm2', '/admin/missed-days'], ['Members with no family2', '/admin/families']]);
    expect(screen.getByText('1 in a family with no buddy · everyone’s week and membership')).toBeTruthy();
  });

  it('EMAIL-LIMIT: from 210 people sent a code in 24 hours, it says what to do, with a space before "emails"', async () => {
    const view = open({ reports: 0, missed: 0, extensions: null, pauses: 0, changes: 0, problems: 0, shop: null });
    view.queryClient.setQueryData(['admin-sign-in-codes', TEST_SPACE.id], 240);
    expect((await screen.findByText(/Sign-in emails are running low/)).closest('p')?.textContent).toBe(
      'Sign-in emails are running low. 240 people were sent a code in the last 24 hours, and about 300 emails can go in a day. Ask newcomers to tap Continue with Google: it needs no email.');
  });

  it('says so when nothing is waiting', async () => {
    open({ reports: 0, missed: 0, extensions: null, pauses: 0, changes: 0, problems: 0, shop: null });
    // OWNER-ONLY (800000): payments are the owner's, so an admin isn't sent there.
    expect(await screen.findByText('Nothing is waiting for you here.')).toBeTruthy();
  });

  it('#759 review: when no count could be read, it never says nothing is waiting, and offers Try again', async () => {
    open({ reports: null, missed: null, extensions: null, pauses: null, changes: null, problems: null, shop: null });
    expect((await screen.findByRole('alert')).textContent).toBe('We couldn’t check everything. Check your connection.');
    expect(screen.queryByText(/^Nothing is waiting for you here/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('#759 review: some counts read: shows those, and says it couldn\'t check the rest', async () => {
    open({ reports: 0, missed: 2, extensions: null, pauses: null, changes: null, problems: 0, shop: null });
    const needs = await screen.findByRole('region', { name: 'Needs you' });
    expect(within(needs).getAllByRole('link').map((a) => a.textContent)).toEqual(['Voice notes and proofs to confirm2']);
    expect(within(needs).getByRole('alert').textContent).toBe('We couldn’t check everything. Check your connection.');
  });

  it('the laptop menu highlights the page you are on', async () => {
    open({ reports: 0, missed: 0, extensions: null, pauses: 0, changes: 0, problems: 0, shop: null });
    const menu = await screen.findByRole('navigation', { name: 'Admin' });
    expect(within(menu).getByRole('link', { name: 'Admin home' }).getAttribute('aria-current')).toBe('page');
    expect(within(menu).getByRole('link', { name: 'Events' })).toBeTruthy();
    expect(within(menu).getByRole('link', { name: 'Invites' })).toBeTruthy();
  });
});

describe('#759 review: the admin home row on You', () => {
  function you(counts: object) {
    const view = renderApp('/you', { spaces: [{ ...TEST_SPACE, role: 'admin' }] });
    view.queryClient.setQueryData([...adminCountsKey(TEST_SPACE.id), false, false], counts);
    return view;
  }

  it('is the one admin row, with everything else behind it', async () => {
    you({ reports: 0, missed: 2, extensions: null, pauses: 0, changes: 1, problems: 0, shop: null });
    const group = within(await screen.findByRole('region', { name: 'Admin' }));
    const links = group.getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]!.getAttribute('href')).toBe('/admin');
    expect(links[0]!.textContent).toContain('Admin tools');
    expect(screen.queryByRole('link', { name: /^Payments/ })).toBeNull();
  });

  it('a moderator gets the one page they work on, and a member gets nothing', async () => {
    const mod = renderApp('/you', { spaces: [{ ...TEST_SPACE, role: 'moderator' }] });
    expect((await screen.findByRole('link', { name: /^Moderation queue/ })).getAttribute('href')).toBe('/community/moderation');
    expect(screen.queryByText('Admin tools')).toBeNull();
    mod.unmount();
    renderApp('/you');
    await screen.findByRole('region', { name: 'Your account' });
    expect(screen.queryByRole('region', { name: 'Admin' })).toBeNull();
  });

  it('gives the count when every one was read', async () => {
    you({ reports: 0, missed: 2, extensions: null, pauses: 0, changes: 1, problems: 0, shop: null });
    // The number once, as the red badge; a screen reader hears what it counts.
    expect((await screen.findByRole('link', { name: /^Admin tools/ })).textContent).toContain('3 waiting');
    expect(screen.getByText('What needs you, and every admin page')).toBeTruthy();
    expect(screen.queryByText(/3 waiting for you/)).toBeNull();
  });

  it('sits above everything else while something waits, and lower down when nothing does', async () => {
    const groups = () => screen.getAllByRole('region').map((g) => g.getAttribute('aria-label') ?? g.querySelector('h2')?.textContent).filter((n) => ['Admin', 'Your account', 'Your record', 'Help and settings'].includes(n!));
    const view = you({ reports: 0, missed: 2, extensions: null, pauses: 0, changes: 1, problems: 0, shop: null });
    await screen.findByRole('region', { name: 'Admin' });
    await waitFor(() => expect(groups()).toEqual(['Admin', 'Your account', 'Your record', 'Help and settings']));
    view.unmount();
    you({ reports: 0, missed: 0, extensions: null, pauses: 0, changes: 0, problems: 0, shop: null });
    await screen.findByRole('region', { name: 'Admin' });
    expect(groups()).toEqual(['Your account', 'Your record', 'Admin', 'Help and settings']);
  });

  it('never reads as nothing waiting when it couldn\'t count', async () => {
    you({ reports: null, missed: null, extensions: null, pauses: null, changes: null, problems: null, shop: null });
    expect(await screen.findByText('We couldn’t check what’s waiting. Open to try again.')).toBeTruthy();
    expect(screen.queryByText('What needs you, and every admin page')).toBeNull();
  });

  it('with some read, says what it found and that it couldn\'t check the rest', async () => {
    you({ reports: 0, missed: 2, extensions: null, pauses: null, changes: 0, problems: 0, shop: null });
    expect((await screen.findByRole('link', { name: /^Admin tools/ })).textContent).toContain('2 waiting');
    expect(screen.getByText('We couldn’t check everything.')).toBeTruthy();
  });
});

// PARDON-NO-PANEL (Reviewer, #830 27 Dec c663): with pardons on and fewer than three who can vote, the admin home says so
// once, with the way to Members.
describe('PARDON-NO-PANEL on the admin home', () => {
  const counts = { reports: 0, missed: 0, extensions: null, pauses: 0, changes: 0, problems: 0, shop: null };
  const member = (n: number, over: object = {}) => ({ user_id: `m${n}`, first_name: `Member ${n}`, status: 'on_track', pardon_reviewer: false, joined_at: '2026-12-01T00:00:00Z', ...over });
  function open(pardon: boolean, members: object[]) {
    const view = renderApp('/admin', { spaces: [{ ...TEST_SPACE, role: 'admin' }] });
    view.queryClient.setQueryData(adminMembersKey(TEST_SPACE.id), members);
    view.queryClient.setQueryData([...adminCountsKey(TEST_SPACE.id), false, false], counts);
    view.queryClient.setQueryData(spaceRulesKey(TEST_SPACE.id), { standard: 80, lockTime: '23:00:00', mustFails: true, reflectionMinutes: 5,
      notesDue: '09:00:00', buddyMinutes: 2, pledgeKobo: 0, pledgeHours: 72, leave: 1, pardon });
    return view;
  }
  it('two on the panel (one more has left): says so, with the way to Members', async () => {
    open(true, [member(1, { pardon_reviewer: true }), member(2, { pardon_reviewer: true }), member(3, { pardon_reviewer: true, status: 'inactive' }), member(4)]);
    const note = await screen.findByText(/Pardons need a panel of 3\./);
    expect(note.closest('p')!.textContent).toBe('Pardons need a panel of 3. Two members are on it now, so nobody can ask for a pardon. Choose them in Members.');
    expect(within(note.closest('p')!).getByRole('link', { name: 'Choose them in Members' }).getAttribute('href')).toBe('/admin/members');
  });
  it('three on the panel, or pardons off: nothing said', async () => {
    const view = open(true, [member(1, { pardon_reviewer: true }), member(2, { pardon_reviewer: true }), member(3, { pardon_reviewer: true })]);
    await screen.findByRole('region', { name: 'Needs you' });
    expect(screen.queryByText(/Pardons need a panel/)).toBeNull();
    view.unmount();
    open(false, [member(1)]);
    await screen.findByRole('region', { name: 'Needs you' });
    expect(screen.queryByText(/Pardons need a panel/)).toBeNull();
  });
});
