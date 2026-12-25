// POST-SHEET and DELETE-MY-POST (Reviewer, #830 25 Dec): a post's choices in a sheet, and deleting your own post or comment.
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PostDetail } from '../../lib/community';
import { FeedCard, whatGoes, type PhotoPost } from './Feed';
import { DetailView } from './Pages';

afterEach(cleanup);
const post: PhotoPost = {
  id: 'p1', kind: 'rant', author: null, anonymous: true, family: false, body: 'A made-up rant',
  created_at: new Date(Date.now() - 2 * 60_000).toISOString(), me: false, followed: false,
  reaction_count: 0, reacted: false, reply_count: 0, saved: false,
};
const open = (p: PhotoPost, write = vi.fn(async () => {})) => {
  render(<MemoryRouter><FeedCard post={p} write={write} onHide={() => {}} /></MemoryRouter>);
  return write;
};

describe('POST-SHEET: the choices open in a sheet', () => {
  it('someone else\'s unnamed rant: "This post", Repost, then Report last; no Delete, no Follow or Mute without a name', async () => {
    open(post);
    const more = screen.getByRole('button', { name: 'More options' });
    expect(more.getAttribute('aria-haspopup')).toBe('dialog');
    await userEvent.click(more);
    const sheet = screen.getByRole('dialog', { name: 'This post' });
    const rows = within(sheet).getAllByRole('button').map((b) => b.textContent);
    expect(rows).toEqual(['Repost', 'Report post', 'Close']);
    expect(within(sheet).queryByRole('button', { name: /Delete/ })).toBeNull();
  });
  it('a named post: Follow and Mute with the name; Hide only where can_hide', async () => {
    open({ ...post, kind: 'wins', author: 'Made-up Aisha', anonymous: false, can_hide: true });
    await userEvent.click(screen.getByRole('button', { name: 'More options' }));
    const rows = within(screen.getByRole('dialog')).getAllByRole('button').map((b) => b.textContent);
    expect(rows).toEqual(['Follow Made-up Aisha', 'Mute Made-up Aisha', 'Hide post', 'Report post', 'Close']);
  });
  it('Report opens its form in the sheet', async () => {
    const write = open(post);
    await userEvent.click(screen.getByRole('button', { name: 'More options' }));
    await userEvent.click(screen.getByRole('button', { name: 'Report post' }));
    const form = screen.getByRole('dialog', { name: 'Report post' });
    await userEvent.type(within(form).getByLabelText('Reason for reporting'), 'A made-up reason');
    await userEvent.click(within(form).getByRole('button', { name: 'Send report' }));
    expect(write).toHaveBeenCalledWith('report_community_post', { p_post: 'p1', p_reason: 'A made-up reason' });
  });
});

describe('DELETE-MY-POST', () => {
  it('your own rant: "Your rant", Share, Save, then Delete my rant; asked once, naming only what it has', async () => {
    const write = open({ ...post, me: true, attachment: 'post_image', images: 4, reply_count: 2 });
    await userEvent.click(screen.getByRole('button', { name: 'More options' }));
    const rows = within(screen.getByRole('dialog', { name: 'Your rant' })).getAllByRole('button').map((b) => b.textContent);
    expect(rows).toEqual(['Share', 'Save', 'Delete my rant', 'Close']);
    await userEvent.click(screen.getByRole('button', { name: 'Delete my rant' }));
    const ask = screen.getByRole('dialog', { name: 'Delete your rant?' });
    expect(ask.textContent).toContain('Your words, photos and the comments go for everyone. You can’t undo this.');
    expect(write).not.toHaveBeenCalled();
    await userEvent.click(within(ask).getByRole('button', { name: 'Delete my rant' }));
    expect(write).toHaveBeenCalledWith('delete_my_community_post', { p_post: 'p1' });
  });
  it('"Keep it" deletes nothing', async () => {
    const write = open({ ...post, me: true, kind: 'dua', anonymous: false });
    await userEvent.click(screen.getByRole('button', { name: 'More options' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete my du’a' }));
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Delete your du’a?' })).getByRole('button', { name: 'Keep it' }));
    expect(write).not.toHaveBeenCalled();
  });
  it('names only what the post has', () => {
    expect(whatGoes({ attachment: undefined, reply_count: 0 } as never)).toBe('Your words go for everyone. You can’t undo this.');
    expect(whatGoes({ attachment: 'post_voice_note', reply_count: 1 } as never)).toBe('Your words, voice note and the comments go for everyone. You can’t undo this.');
  });
  it('already deleted (a second tap): no error is shown', async () => {
    const write = vi.fn(async () => { throw new Error('not_allowed'); });
    open({ ...post, me: true }, write);
    await userEvent.click(screen.getByRole('button', { name: 'More options' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete my rant' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete my rant' }));
    expect(screen.queryByText('Couldn’t delete it. Try again.')).toBeNull();
  });
  it('your own comment: Delete, asked once; someone else\'s has none', async () => {
    const write = vi.fn(async () => {});
    const detail = {
      post: { ...post, author: 'Made-up Bola', anonymous: false, kind: 'wins' },
      replies: [
        { id: 'r1', parent_id: null, author: 'You', body: 'Mine', me: true, hidden: false },
        { id: 'r2', parent_id: 'r1', author: 'Made-up Bola', body: 'Theirs', me: false, hidden: false },
      ],
    } as unknown as PostDetail;
    render(<MemoryRouter><DetailView detail={detail} write={write} /></MemoryRouter>);
    const deletes = screen.getAllByRole('button', { name: 'Delete your comment' });
    expect(deletes).toHaveLength(1);
    await userEvent.click(deletes[0]!);
    const ask = screen.getByRole('dialog', { name: 'Delete your comment?' });
    expect(ask.textContent).toContain('Your comment goes for everyone, and the replies to it stay. You can’t undo this.');
    await userEvent.click(within(ask).getByRole('button', { name: 'Delete my comment' }));
    expect(write).toHaveBeenCalledWith('delete_my_community_reply', { p_reply: 'r1' });
    expect(await screen.findByText('Your comment was deleted.')).toBeTruthy();
  });
});
