// UX-COMMUNITY (the UX Auditor's findings on #27, 22 Dec): the feed, the post page and New post.
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PostDetail } from '../../lib/community';
import { FeedCard, FeedView, type PhotoPost } from './Feed';
import { DetailView, NewPostView } from './Pages';

afterEach(cleanup);
const post: PhotoPost = {
  id: 'p1', kind: 'rant', author: null, anonymous: true, family: false, body: 'A long day at work',
  created_at: new Date(Date.now() - 2 * 60_000).toISOString(), me: false, followed: false,
  reaction_count: 0, reacted: false, reply_count: 0, saved: false,
};
const compose = (search = '') => {
  const save = vi.fn(async () => {});
  render(<MemoryRouter initialEntries={['/community/new' + search]}><NewPostView space="s" canModerate={false} save={save} /></MemoryRouter>);
  return save;
};
const type = (name: string) => screen.getByRole('radio', { name }) as HTMLInputElement;

describe('UX-COMMUNITY: New post', () => {
  it('N-42: opened without a type it is "New post", with the four types to pick from and none picked', async () => {
    const save = compose();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('New post');
    expect(screen.getAllByRole('radio').map((r) => (r as HTMLInputElement).checked)).toEqual([false, false, false, false]);
    expect(screen.queryByRole('switch')).toBeNull();
    await userEvent.type(screen.getByRole('textbox', { name: 'Your post' }), 'I read all of it');
    const publish = screen.getByRole('button', { name: 'Publish' }) as HTMLButtonElement;
    expect(publish.disabled).toBe(true);
    await userEvent.click(type('Win'));
    await userEvent.click(publish);
    expect(save).toHaveBeenCalledWith('create_community_post', expect.objectContaining({ p_kind: 'wins', p_anonymous: false }));
  });

  it('N-42: a rant and a du’a start anonymous, and the member’s own choice is kept when the type changes', async () => {
    compose('?kind=rant');
    expect((screen.getByRole('switch') as HTMLInputElement).checked).toBe(true);
    await userEvent.click(type('Du’a'));
    expect((screen.getByRole('switch') as HTMLInputElement).checked).toBe(true);
    await userEvent.click(screen.getByRole('switch'));
    await userEvent.click(type('Rant'));
    expect((screen.getByRole('switch') as HTMLInputElement).checked).toBe(false);
  });

  it('P-17: the count is shown against its limit, and there is no third prompt', () => {
    compose('?kind=rant');
    expect(screen.getByText('0 / 2,000')).toBeTruthy();
    expect(screen.queryByText('Take your time. Find your words.')).toBeNull();
  });
});

describe('UX-COMMUNITY: the feed', () => {
  it('N-14: a post nobody has reacted to doesn’t say "0 people"', () => {
    render(<MemoryRouter><FeedCard post={post} write={vi.fn()} /></MemoryRouter>);
    expect(screen.queryByText(/^0 /)).toBeNull();
  });

  it('P-14: an anonymous post has its name and time on one line', () => {
    render(<MemoryRouter><FeedCard post={post} write={vi.fn()} /></MemoryRouter>);
    expect(screen.getByText('Anonymous').parentElement).toBe(screen.getByText('2m').parentElement);
  });

  it('N-47, P-15, P-16: one prompt on every wall, "Good deed" in full, and a named way to saved posts', async () => {
    const onCompose = vi.fn();
    render(<MemoryRouter><FeedView kind="all" me={{ firstName: 'Aisha', initials: 'A' }} onCompose={onCompose} savedTo="/community/saved"
      feed={{ posts: [], more: false, can_moderate: false, prompt: '' }} write={vi.fn()} page={1} onPage={() => {}} /></MemoryRouter>);
    const start = within(screen.getByRole('region', { name: 'Start a post' }));
    await userEvent.click(start.getByRole('button', { name: 'What’s on your mind, Aisha?' }));
    expect(onCompose).toHaveBeenLastCalledWith(undefined);
    expect(start.getByRole('button', { name: 'Good deed' })).toBeTruthy();
    expect(start.getByRole('link', { name: 'Saved posts' }).getAttribute('href')).toBe('/community/saved');
  });
});

describe('UX-COMMUNITY: the post page', () => {
  const detail: PostDetail = {
    post: { ...post, reply_count: 2, newest_reply: { author: 'Bilal', body: 'Same here' } } as PostDetail['post'],
    replies: [{ id: 'r1', parent_id: null, author: 'Aisha', body: 'Try ten minutes' }, { id: 'r2', parent_id: 'r1', author: 'Bilal', body: 'Same here' }],
  };
  const open = () => {
    const write = vi.fn(async () => {});
    render(<MemoryRouter><DetailView detail={detail} write={write} /></MemoryRouter>);
    return write;
  };

  it('M-39, N-43: comments are bubbles under "Comments", each shown once', () => {
    open();
    expect(screen.getByRole('heading', { name: 'Comments' })).toBeTruthy();
    expect(screen.getAllByText('Same here')).toHaveLength(1);
    expect(screen.queryByText('Write a reply')).toBeNull();
  });

  it('M-39: Send waits for words, then comments on the post', async () => {
    const write = open();
    const send = screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    await userEvent.type(screen.getByRole('textbox', { name: 'Write a comment' }), 'You’ve got this');
    await userEvent.click(send);
    expect(write).toHaveBeenCalledWith('reply_community_post', expect.objectContaining({ p_post: 'p1', p_parent: null, p_body: 'You’ve got this' }));
  });

  it('N-43: Reply answers one comment, says whose, and can be cancelled', async () => {
    const write = open();
    await userEvent.click(screen.getByRole('button', { name: 'Reply to Aisha' }));
    const box = screen.getByRole('textbox', { name: 'Reply to Aisha' });
    expect(document.activeElement).toBe(box);
    await userEvent.type(box, 'Good idea');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(write).toHaveBeenCalledWith('reply_community_post', expect.objectContaining({ p_parent: 'r1', p_body: 'Good idea' }));
    await userEvent.click(screen.getByRole('button', { name: 'Reply to Bilal' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('textbox', { name: 'Write a comment' })).toBeTruthy();
  });
});
