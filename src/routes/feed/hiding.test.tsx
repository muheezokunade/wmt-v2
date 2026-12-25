import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CommunityPost, CommunityReply } from '../../lib/community';
import type { FamilyPost } from '../../lib/familySpace';
import { FamilyMessages } from '../community/FamilyMessages';
import { FeedView } from './Feed';
import { DetailView, ModerationView } from './Pages';
import { keepPlaces } from './useHiding';

// HIDE (the Reviewer, 23 Dec): taking down a post, a comment or a family message, and undoing it.
afterEach(cleanup);
const post = (id: string, more: Partial<CommunityPost> = {}): CommunityPost => ({ id, kind: 'rant', author: 'Tunde', anonymous: false, family: false, created_at: '2026-12-30T20:00:00Z',
  body: `Post ${id}`, me: false, followed: false, reaction_count: 0, reacted: false, reply_count: 0, ...more });
const reply = (id: string, more: Partial<CommunityReply> = {}): CommunityReply => ({ id, parent_id: null, author: 'Yusuf', body: `Comment ${id}`, ...more });
const feed = (posts: CommunityPost[]) => ({ posts, more: false, can_moderate: true, prompt: '' });

it('puts a hidden one back where it was, even when the list no longer has it', () => {
  const [a, b, c] = ['a', 'b', 'c'].map((id) => ({ id })) as [{ id: string }, { id: string }, { id: string }];
  expect(keepPlaces([a, c], [{ item: b, after: 'a' }])).toEqual([a, b, c]);
  expect(keepPlaces([b, c], [{ item: a, after: null }])).toEqual([a, b, c]);
  expect(keepPlaces([a, b, c], [{ item: b, after: 'a' }])).toEqual([a, b, c]);
});

describe('a post', () => {
  it('asks first, hides, and one tap undoes it after the feed is read again', async () => {
    const user = userEvent.setup();
    const write = vi.fn(async () => undefined);
    const view = (posts: CommunityPost[]) => <MemoryRouter><FeedView feed={feed(posts)} write={write} page={1} onPage={vi.fn()} /></MemoryRouter>;
    const all = [post('1', { can_hide: true }), post('2', { can_hide: true })];
    const { rerender } = render(view(all));
    await user.click(screen.getAllByRole('button', { name: 'More options' })[1]!);
    await user.click(screen.getByRole('button', { name: 'Hide post' }));
    expect(write).not.toHaveBeenCalled();
    await user.click(within(screen.getByRole('dialog', { name: 'Hide this post?' })).getByRole('button', { name: 'Hide post' }));
    expect(write).toHaveBeenCalledWith('moderate_message', { p_what: 'post', p_id: '2', p_do: 'hide' });
    rerender(view([all[0]!]));
    expect(screen.getByText('Post hidden.')).toBeTruthy();
    expect(screen.queryByText('Post 2')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(write).toHaveBeenLastCalledWith('moderate_message', { p_what: 'post', p_id: '2', p_do: 'show' });
    rerender(view(all));
    expect(screen.getByText('Post 2')).toBeTruthy();
  });

  it('isn’t offered to a member; the author of a hidden one is told, with nothing to tap', async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><FeedView feed={feed([post('1'), post('2', { me: true, hidden: true })])} write={vi.fn()} page={1} onPage={vi.fn()} /></MemoryRouter>);
    await user.click(screen.getByRole('button', { name: 'More options' }));
    expect(screen.queryByRole('button', { name: 'Hide post' })).toBeNull();
    const mine = screen.getByText('An admin has hidden this. Other members can’t see it.').closest('article')!;
    expect(mine.textContent).toContain('Post 2');
    expect(within(mine).queryByRole('button')).toBeNull();
  });

  it('says what to do when the second sign-in step is missing, and stays up', async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><FeedView feed={feed([post('1', { can_hide: true })])} write={vi.fn(async () => { throw new Error('moderator_required'); })} page={1} onPage={vi.fn()} /></MemoryRouter>);
    await user.click(screen.getByRole('button', { name: 'More options' }));
    await user.click(screen.getByRole('button', { name: 'Hide post' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Hide post' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/second sign-in step/);
    expect(screen.getByText('Post 1')).toBeTruthy();
  });
});

describe('a comment', () => {
  const page = (replies: CommunityReply[], more: Partial<CommunityPost> = {}, write = vi.fn(async () => undefined)) =>
    <MemoryRouter><DetailView detail={{ post: post('1', more), replies }} write={write} /></MemoryRouter>;

  it('has Hide beside Reply for whoever may, and Undo after', async () => {
    const user = userEvent.setup();
    const write = vi.fn(async () => undefined);
    render(page([reply('a'), reply('b')], { can_hide: true }, write));
    await user.click(screen.getAllByRole('button', { name: 'Hide Yusuf’s comment' })[0]!);
    await user.click(within(screen.getByRole('dialog', { name: 'Hide this comment?' })).getByRole('button', { name: 'Hide comment' }));
    expect(write).toHaveBeenCalledWith('moderate_message', { p_what: 'comment', p_id: 'a', p_do: 'hide' });
    expect(screen.getByText('Comment hidden.')).toBeTruthy();
    expect(screen.getByRole('heading', { name: '1 comment' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByRole('heading', { name: '2 comments' })).toBeTruthy();
  });

  it('a member sees no Hide; a hidden comment with a reply keeps its place without a name or words', () => {
    render(page([reply('a', { hidden: true, author: null, body: null }), reply('b', { parent_id: 'a' }), reply('c', { hidden: true, me: true })]));
    expect(screen.queryByRole('button', { name: /^Hide/ })).toBeNull();
    expect(screen.getByText('This comment was hidden.')).toBeTruthy();
    expect(screen.getByText('An admin has hidden this. Other members can’t see it.')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^Reply to/ })).toHaveLength(1);
    expect(screen.getByRole('heading', { name: '1 comment' })).toBeTruthy();
  });

  it('nobody can write under their own hidden post', () => {
    render(page([], { me: true, hidden: true }));
    expect(screen.getByText('An admin has hidden this. Other members can’t see it.')).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByText(/Yours can be the first/)).toBeNull();
  });
});

describe('a family message', () => {
  const msg = (id: string, author_id: string | null, more: Partial<FamilyPost> = {}): FamilyPost => ({ id, author_id, kind: 'text', body: `Message ${id}`, created_at: '2026-12-30T20:00:00Z', ...more });
  const chat = (canHide: boolean, onReport = vi.fn(async () => undefined), onModerate = vi.fn(async () => undefined)) => {
    render(<FamilyMessages posts={[msg('1', 'yusuf'), msg('2', 'me', { hidden_at: '2026-12-30T21:00:00Z' }), msg('3', null, { kind: 'prompt' })]} me="me" names={new Map([['yusuf', 'Yusuf'], ['me', 'You']])}
      dayOf={() => 'Today'} canHide={canHide} onPlay={vi.fn()} onReport={onReport} onModerate={onModerate} />);
    return { onReport, onModerate };
  };

  it('anyone in the family can report someone else’s, and isn’t offered Hide', async () => {
    const user = userEvent.setup();
    const { onReport } = chat(false);
    expect(screen.getAllByRole('button', { name: /^Options for/ })).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: /^Options for Yusuf’s message/ }));
    expect(screen.queryByRole('button', { name: 'Hide message' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Report message' }));
    await user.type(screen.getByLabelText('Reason for reporting'), 'Unkind');
    await user.click(screen.getByRole('button', { name: 'Send report' }));
    expect(onReport).toHaveBeenCalledWith('1', 'Unkind');
    expect(await screen.findByText('Report sent. An admin or moderator will look at it.')).toBeTruthy();
    expect(screen.getByText('An admin has hidden this. Other members can’t see it.')).toBeTruthy();
  });

  it('says so when an admin already looked at their report', async () => {
    const user = userEvent.setup();
    chat(false, vi.fn(async () => { throw new Error('already_reviewed'); }));
    await user.click(screen.getByRole('button', { name: /^Options for/ }));
    await user.click(screen.getByRole('button', { name: 'Report message' }));
    await user.type(screen.getByLabelText('Reason for reporting'), 'Again');
    await user.click(screen.getByRole('button', { name: 'Send report' }));
    expect((await screen.findByRole('alert')).textContent).toBe('An admin or moderator has already looked at your report and left it up.');
    expect(screen.queryByText(/^Report sent/)).toBeNull();
  });

  it('an admin in the family can hide it and undo that', async () => {
    const user = userEvent.setup();
    const { onModerate } = chat(true);
    await user.click(screen.getByRole('button', { name: /^Options for/ }));
    await user.click(screen.getByRole('button', { name: 'Hide message' }));
    await user.click(within(screen.getByRole('dialog', { name: 'Hide this message?' })).getByRole('button', { name: 'Hide message' }));
    expect(onModerate).toHaveBeenCalledWith('1', 'hide');
    expect(screen.getByText('Message hidden.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(onModerate).toHaveBeenLastCalledWith('1', 'show');
  });
});

it('the queue has reported family messages, and what was hidden lately with Show again', async () => {
  const user = userEvent.setup();
  const write = vi.fn(async () => undefined);
  const play = vi.fn(async () => undefined);
  render(<MemoryRouter><ModerationView write={write} play={play} posts={[{ what: 'family', id: 'f', family: 'Sabr', body: '', author: 'Yusuf', anonymous: false, reasons: ['Unkind'], voice: 'v', seconds: 9 }]}
    hidden={[{ what: 'comment', id: 'c', body: 'Gone', author: 'Tunde', anonymous: false, family: null, hidden_at: '2026-12-30T10:00:00Z', can_show: true },
      { what: 'post', id: 'p', body: 'Mine', author: 'Hafsa', anonymous: false, family: null, hidden_at: '2026-12-30T10:00:00Z', can_show: false }]} /></MemoryRouter>);
  expect(screen.getByText('In the Sabr family’s private chat')).toBeTruthy();
  await user.click(screen.getByRole('button', { name: /^Play voice note from Yusuf/ }));
  expect(play).toHaveBeenCalledWith('v');
  await user.click(screen.getByRole('button', { name: 'Keep message' }));
  expect(write).toHaveBeenLastCalledWith('moderate_message', { p_what: 'family', p_id: 'f', p_do: 'keep' });
  expect(screen.getAllByRole('button', { name: /^Show again/ })).toHaveLength(1);
  await user.click(screen.getByRole('button', { name: 'Show again: Tunde’s comment' }));
  expect(write).toHaveBeenLastCalledWith('moderate_message', { p_what: 'comment', p_id: 'c', p_do: 'show' });
});

it('nobody decides on a report about their own', () => {
  const mine = { id: 'p', body: 'Mine', author: 'Hafsa', author_id: 'me', anonymous: false, reasons: ['Unkind'] };
  render(<MemoryRouter><ModerationView write={vi.fn()} me="me" posts={[mine, { ...mine, id: 'q', author_id: 'other' }]} /></MemoryRouter>);
  expect(screen.getAllByText('This is yours, so someone else has to decide.')).toHaveLength(1);
  expect(screen.getAllByRole('button', { name: 'Keep post' })).toHaveLength(1);
});
it('the hidden list doesn’t say who wrote an anonymous post', () => {
  render(<MemoryRouter><ModerationView write={vi.fn()} me="me" posts={[]} hidden={[{ what: 'post', id: 'p', body: 'A rant', author: null, anonymous: true, family: null, hidden_at: '2026-12-22T10:00:00Z', can_show: true }]} /></MemoryRouter>);
  expect(screen.getByText('Anonymous member')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Show again: Anonymous member’s post' })).toBeTruthy();
});
