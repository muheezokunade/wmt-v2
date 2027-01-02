// UX-COMMUNITY (the UX Auditor's findings on #27, 22 Dec): the feed, the post page and New post.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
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
    expect(screen.getAllByRole('radio', { name: /^(Rant|Du’a|Win|Deed)$/ }).map((r) => (r as HTMLInputElement).checked)).toEqual([false, false, false, false]);
    expect(screen.queryByRole('switch')).toBeNull();
    // A voice note is a rant's own, so it waits until Rant is picked.
    expect(screen.queryByRole('button', { name: 'Record a voice rant' })).toBeNull();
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

  it('COMMUNITY-LOOK: one question that follows the kind, a button that names it, and a count only near the limit', async () => {
    compose('?kind=rant');
    const box = screen.getByRole('textbox', { name: 'Your post' }) as HTMLTextAreaElement;
    expect(box.placeholder).toBe('What’s on your mind?');
    expect(screen.getByRole('button', { name: 'Publish rant' })).toBeTruthy();
    await userEvent.click(type('Win'));
    expect(box.placeholder).toBe('What went well?');
    expect(screen.getByRole('button', { name: 'Publish win' })).toBeTruthy();
    expect(screen.queryByText(/characters left/)).toBeNull();
    fireEvent.change(box, { target: { value: 'a'.repeat(1950) } });
    expect(screen.getByText('50 characters left')).toBeTruthy();
  });
  it('COMMUNITY-LOOK: who sees it is one of two, and goes with the post', async () => {
    const save = compose('?kind=deeds');
    expect((screen.getByRole('radio', { name: 'All of WMT' }) as HTMLInputElement).checked).toBe(true);
    await userEvent.click(screen.getByRole('radio', { name: 'My family only' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Your post' }), 'Fed a neighbour');
    await userEvent.click(screen.getByRole('button', { name: 'Publish deed' }));
    expect(save).toHaveBeenCalledWith('create_community_post', expect.objectContaining({ p_family: true, p_anonymous: false }));
  });
});

describe('COMMUNITY-LOOK: changing the kind with something attached', () => {
  const record = async () => {
    compose('?kind=rant');
    await userEvent.click(screen.getByRole('button', { name: 'Record a voice rant' }));
  };
  it('asks before a recording is thrown away, and keeps it when she says keep', async () => {
    await record();
    await userEvent.click(type('Win'));
    const sheet = screen.getByRole('dialog', { name: 'Remove what you attached?' });
    expect(within(sheet).getByText('Only a rant can have photos or a voice note. Remove them?')).toBeTruthy();
    expect(type('Rant').checked).toBe(true);
    await userEvent.click(within(sheet).getByRole('button', { name: 'Keep my rant' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(type('Rant').checked).toBe(true);
    expect(screen.getByRole('button', { name: 'Cancel recording' })).toBeTruthy();
  });
  it('removes it and changes the kind when she says so, and never asks with nothing attached', async () => {
    await record();
    await userEvent.click(type('Win'));
    await userEvent.click(screen.getByRole('button', { name: 'Remove and change' }));
    expect(type('Win').checked).toBe(true);
    expect(screen.queryByRole('button', { name: 'Cancel recording' })).toBeNull();
    await userEvent.click(type('Deed'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(type('Deed').checked).toBe(true);
  });
});

describe('UX-COMMUNITY: the feed', () => {
  it('N-14: a post nobody has reacted to doesn’t say "0 people"', () => {
    render(<MemoryRouter><FeedCard post={post} write={vi.fn()} /></MemoryRouter>);
    expect(screen.queryByText(/^0 /)).toBeNull();
  });

  it('COMMUNITY-LOOK: an anonymous post says so, and who sees it, but no belt or family', () => {
    render(<MemoryRouter><FeedCard post={{ ...post, belt: 'green', family_name: 'Sabr' }} write={vi.fn()} /></MemoryRouter>);
    expect(screen.getByText('Anonymous member')).toBeTruthy();
    expect(screen.getByText('2m · Only members see this')).toBeTruthy();
    expect(screen.queryByText(/Sabr|Green belt/)).toBeNull();
  });

  it('N-47: one prompt on every wall', async () => {
    const onCompose = vi.fn();
    render(<MemoryRouter><FeedView kind="all" me={{ firstName: 'Aisha', initials: 'A' }} onCompose={onCompose}
      feed={{ posts: [], more: false, can_moderate: false, prompt: '' }} write={vi.fn()} page={1} onPage={() => {}} /></MemoryRouter>);
    const start = within(screen.getByRole('region', { name: 'Start a post' }));
    await userEvent.click(start.getByRole('button', { name: 'Share with WMT, Aisha' }));
    expect(onCompose).toHaveBeenLastCalledWith(undefined);
    expect(start.getByRole('button', { name: 'Deed' })).toBeTruthy();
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

  it('M-39, N-43: comments are bubbles under their number, each shown once', () => {
    open();
    expect(screen.getByRole('heading', { name: '2 comments' })).toBeTruthy();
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

describe('ANON-COMMENTS: a comment without a name', () => {
  const open = (over: Partial<PostDetail['post']>, write = vi.fn(async () => {})) => {
    const detail: PostDetail = { post: { ...post, reply_count: 1, ...over }, replies: [{ id: 'r1', parent_id: null, author: 'Anonymous', body: 'Same here' }] };
    render(<MemoryRouter><DetailView detail={detail} write={write} initials="AB" /></MemoryRouter>);
    return write;
  };
  const choice = () => screen.queryByRole('switch', { name: 'Comment without my name' }) as HTMLInputElement | null;
  const send = async (words: string) => {
    await userEvent.type(screen.getByRole('textbox'), words);
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
  };

  it.each([['rant', true], ['dua', true], ['wins', false], ['deeds', false], ['announcement', false]] as const)('for %s the switch starts at %s', async (kind, on) => {
    const write = open({ kind, anonymous: false, author: 'Yusuf', me: false });
    expect(choice()!.checked).toBe(on);
    // Her initials are beside the box only when her name goes with the comment.
    expect(Boolean(screen.queryByText('AB'))).toBe(!on);
    await send('With you');
    expect(write).toHaveBeenCalledWith('reply_community_post', expect.objectContaining({ p_body: 'With you', p_anonymous: on }));
  });

  it('keeps her choice for the next comment on the page', async () => {
    const write = open({ kind: 'rant', me: false });
    await userEvent.click(choice()!);
    expect(screen.getByText('AB')).toBeTruthy();
    await send('First one');
    await send('Second one');
    expect(write).toHaveBeenCalledTimes(2);
    expect(write).toHaveBeenLastCalledWith('reply_community_post', expect.objectContaining({ p_body: 'Second one', p_anonymous: false }));
    expect(choice()!.checked).toBe(false);
  });

  it('a send that failed keeps the words and the choice, and goes as the switch says then', async () => {
    const write = open({ kind: 'wins', me: false }, vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined));
    await send('Maa shaa Allaah');
    expect(screen.getByRole('alert').textContent).toBe('Couldn’t send that. Try again.');
    await userEvent.click(choice()!);
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    const calls = (write as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[1] as Record<string, unknown>);
    expect(calls.map((c) => c.p_anonymous)).toEqual([false, true]);
    expect(calls[1]?.p_id).toBe(calls[0]?.p_id); // The same comment: the database takes the name off if the first did arrive.
  });

  it('under her own anonymous post there is nothing to choose, and it says so', async () => {
    const write = open({ kind: 'rant', anonymous: true, author: null, me: true });
    expect(choice()).toBeNull();
    expect(screen.getByText('This is your anonymous post, so your comments here don’t show your name.')).toBeTruthy();
    expect(screen.queryByText('AB')).toBeNull();
    await send('Thank you all');
    expect(write).toHaveBeenCalledWith('reply_community_post', expect.objectContaining({ p_anonymous: true }));
  });

  it('answering one without a name says "Anonymous member"', async () => {
    open({ kind: 'rant', me: false });
    await userEvent.click(screen.getByRole('button', { name: 'Reply to Anonymous member' }));
    expect(screen.getByText('Replying to Anonymous member')).toBeTruthy();
  });
});
