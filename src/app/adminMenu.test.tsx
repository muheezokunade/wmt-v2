import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TEST_SPACE, renderApp } from '../test/renderApp';

// M-06 (UX audit, 22 Dec): on a laptop, a member who opened an admin address got the whole admin menu.
const open = (path: string, role: 'owner' | 'admin' | 'moderator' | 'member') => renderApp(path, { spaces: [{ ...TEST_SPACE, role }] });

describe('M-06: the admin menu is for people who can use it', () => {
  it.each(['/admin/payments', '/admin/members', '/community/moderation'])('a member at %s gets a way back to Today, not the menu', async (path) => {
    open(path, 'member');
    expect((await screen.findByRole('link', { name: 'Back to Today' })).getAttribute('href')).toBe('/today');
    expect(screen.queryByRole('navigation', { name: 'Admin' })).toBeNull();
  });

  it.each([['owner', '/admin/payments'], ['admin', '/admin/payments'], ['moderator', '/community/moderation']] as const)('%s keeps the menu at %s', async (role, path) => {
    open(path, role);
    expect(await screen.findByRole('navigation', { name: 'Admin' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Back to Today' })).toBeNull();
  });
});
