import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminMember } from '../../lib/adminMembers';
import { communityRpc } from '../../lib/community';
import { countWords } from '../../lib/recentPosts';
import { MemberPosts } from './MemberPosts';

// HIDE-ALL: hide everything one person posted in the last 24 hours, and undo exactly that.
vi.mock('../../lib/community', () => ({ communityRpc: vi.fn() }));
const rpc = vi.mocked(communityRpc);
const member = { user_id: 'h', first_name: 'Halimah', membership_status: 'active' } as AdminMember;
let now: { posts: number; comments: number; sets: unknown[] };
let fails: string | null;
let why: string;
beforeEach(() => {
  fails = null;
  why = 'nope';
  rpc.mockReset();
  rpc.mockImplementation(async (name) => {
    if (name === fails) throw new Error(why);
    if (name === 'hide_recent_posts') now = { posts: 0, comments: 0, sets: [{ id: 's1', hidden_at: '2026-12-31T19:05:00Z', posts: now.posts, comments: now.comments }] };
    if (name === 'show_recent_posts') now = { posts: 12, comments: 1, sets: [] };
    return now;
  });
});
const show = (m = member) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemberPosts member={m} spaceId="sp" /></QueryClientProvider>);

describe('HIDE-ALL: Admin › Members', () => {
  it('says how many, asks first, hides them and undoes that set', async () => {
    const user = userEvent.setup();
    now = { posts: 12, comments: 1, sets: [] };
    show();
    await user.click(await screen.findByRole('button', { name: 'Hide them all' }));
    const sheet = screen.getByRole('dialog', { name: 'Hide everything Halimah posted in the last 24 hours?' });
    expect(within(sheet).getByText(/That’s 12 posts and 1 comment/)).toBeTruthy();
    expect(within(sheet).getByText(/can still post/)).toBeTruthy();
    expect(rpc).not.toHaveBeenCalledWith('hide_recent_posts', expect.anything());
    await user.click(within(sheet).getByRole('button', { name: 'Hide 12 posts and 1 comment' }));
    expect(rpc).toHaveBeenCalledWith('hide_recent_posts', { p_space: 'sp', p_user: 'h' });
    expect((await screen.findByRole('status')).textContent).toMatch(/^12 posts and 1 comment hidden on Thu,? 31 Dec at /);
    expect(screen.queryByRole('dialog')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(rpc).toHaveBeenCalledWith('show_recent_posts', { p_space: 'sp', p_user: 'h', p_set: 's1' });
    expect(await screen.findByRole('button', { name: 'Hide them all' })).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('shows nothing when there is nothing to hide or undo', async () => {
    now = { posts: 0, comments: 0, sets: [] };
    const { container } = show();
    await vi.waitFor(() => expect(rpc).toHaveBeenCalled());
    expect(container.textContent).toBe('');
  });

  it('keeps the sheet open and says so when hiding fails', async () => {
    const user = userEvent.setup();
    now = { posts: 12, comments: 0, sets: [] };
    fails = 'hide_recent_posts';
    show({ ...member, membership_status: 'deactivated' });
    await user.click(await screen.findByRole('button', { name: 'Hide them all' }));
    expect(screen.queryByText(/can still post/)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Hide 12 posts' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Couldn’t hide them. Try again.');
  });

  it('says to hide them one at a time when there are fewer than ten by then', async () => {
    const user = userEvent.setup();
    now = { posts: 10, comments: 0, sets: [] };
    fails = 'hide_recent_posts';
    why = 'too_few';
    show();
    await user.click(await screen.findByRole('button', { name: 'Hide them all' }));
    await user.click(screen.getByRole('button', { name: 'Hide 10 posts' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/^There are fewer than 10 now/);
  });

  it('says so when it couldn’t check', async () => {
    now = { posts: 12, comments: 0, sets: [] };
    fails = 'recent_posts';
    show();
    expect((await screen.findByRole('alert')).textContent).toBe('Couldn\'t check what Halimah posted lately.');
  });

  it('counts in words', () => {
    expect([[1, 0], [0, 2], [3, 1], [0, 0]].map(([posts, comments]) => countWords({ posts: posts!, comments: comments! }))).toEqual(['1 post', '2 comments', '3 posts and 1 comment', '']);
  });
});
