import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ADMIN_GROUPS, adminCountsKey, adminGroupsFor, needsYou, type AdminWho } from '../../lib/adminPages';
import { TEST_SPACE, renderApp } from '../../test/renderApp';

// UX-ADMIN getting around (M-60, M-63, N-121): one list of admin pages, the laptop menu and the admin home.
const ADMIN: AdminWho = { admin: true, moderator: false, ownerSettings: false, platform: false, shop: false, wmt: false };
const labels = (who: AdminWho) => adminGroupsFor(who).flatMap((g) => g.pages.map((p) => p.label));

describe('UX-ADMIN: the admin pages', () => {
  it('lists every admin route once, each with one name', () => {
    const all = ADMIN_GROUPS.flatMap((g) => g.pages);
    expect(new Set(all.map((p) => p.to)).size).toBe(all.length);
    expect(new Set(all.map((p) => p.label)).size).toBe(all.length);
    // M-60: Events and Invites are in it now.
    expect(all.map((p) => p.to)).toEqual(expect.arrayContaining(['/admin/events', '/admin/invites', '/admin/pause-requests', '/admin/store']));
  });

  it('shows each person only what they can open', () => {
    expect(labels(ADMIN)).not.toContain('Coin shop');
    expect(labels(ADMIN)).not.toContain('Who signed up');
    expect(labels(ADMIN)).not.toContain('Space settings');
    expect(labels({ ...ADMIN, shop: true, wmt: true, ownerSettings: true, platform: true })).toEqual(
      expect.arrayContaining(['Coin shop', 'Who signed up', 'Merch store', 'Space settings', 'All Spaces']));
    expect(labels({ ...ADMIN, admin: false, moderator: true })).toEqual(['Moderation queue']);
  });

  it('puts only what can be counted under "Needs you"', () => {
    const counts = { missed: 3, extensions: 0, pauses: 1, problems: null, shop: 4 };
    expect(needsYou(counts, ADMIN).map((r) => [r.label, r.count])).toEqual([
      ['Voice notes and proofs to confirm', 3], ['Requests for more time', 0], ['Pause requests', 1],
    ]);
    expect(needsYou(counts, { ...ADMIN, shop: true }).at(-1)).toEqual({ to: '/admin/shop', label: 'Coin shop requests', count: 4 });
    expect(needsYou(counts, { ...ADMIN, admin: false })).toEqual([]);
  });
});

describe('UX-ADMIN: the admin home', () => {
  function open(counts: object) {
    const view = renderApp('/admin', { spaces: [{ ...TEST_SPACE, role: 'admin' }] });
    view.queryClient.setQueryData([...adminCountsKey(TEST_SPACE.id), false], counts);
    return view;
  }

  it('starts with what waits, most urgent first, then every page grouped', async () => {
    open({ missed: 2, extensions: 0, pauses: 1, problems: 3, shop: null });
    const needs = await screen.findByRole('region', { name: 'Needs you' });
    const links = within(needs).getAllByRole('link').map((a) => a.textContent);
    expect(links).toEqual(['Voice notes and proofs to confirm2', 'Pause requests1', 'Problems reported3']);
    expect(within(needs).getByRole('link', { name: /Pause requests/ }).getAttribute('href')).toBe('/admin/pause-requests');
    for (const group of ['People', 'Days', 'Money', 'Community', 'Setup']) expect(screen.getByRole('region', { name: group })).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Community' })).getByRole('link', { name: /Events/ }).getAttribute('href')).toBe('/admin/events');
  });

  it('says so when nothing is waiting', async () => {
    open({ missed: 0, extensions: 0, pauses: 0, problems: 0, shop: null });
    expect(await screen.findByText('Nothing is waiting for you.')).toBeTruthy();
  });

  it('the laptop menu highlights the page you are on', async () => {
    open({ missed: 0, extensions: 0, pauses: 0, problems: 0, shop: null });
    const menu = await screen.findByRole('navigation', { name: 'Admin' });
    expect(within(menu).getByRole('link', { name: 'Admin home' }).getAttribute('aria-current')).toBe('page');
    expect(within(menu).getByRole('link', { name: 'Events' })).toBeTruthy();
    expect(within(menu).getByRole('link', { name: 'Invites' })).toBeTruthy();
  });
});
