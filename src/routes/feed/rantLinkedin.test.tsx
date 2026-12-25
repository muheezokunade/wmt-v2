// RANT-LINKEDIN (#27, Reviewer 20 Dec): the Community feed like LinkedIn: All first among filter pills, a start-a-post
// card into the composer, one edge-to-edge card per post with a counts line ("You and N others"), four buttons and
// Save, and Saved posts behind the feed's ⋯.
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { reactionLine } from '../../components/ui';
import { postMeta } from '../../lib/postMeta';
import { TEST_SPACE, renderApp } from '../../test/renderApp';
import { FeedCard, FeedView, type PhotoPost } from './Feed';
import { SavedView } from './Pages';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('../../lib/supabase', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/supabase')>();
  return {
    ...real,
    supabase: () => ({
      rpc,
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: { id: 'u', first_name: 'Aisha' }, error: null }), single: () => Promise.resolve({ data: { id: 'u', first_name: 'Aisha' }, error: null }) }), order: () => Promise.resolve({ data: [], error: null }) }) }),
    }),
  };
});
afterEach(() => rpc.mockReset());

const post: PhotoPost = {
  id: 'p1', kind: 'wins', author: 'Yusuf', anonymous: false, family: false, body: 'Finished the Seerah today',
  created_at: new Date(Date.now() - 2 * 3_600_000).toISOString(), me: false, followed: false,
  reaction_count: 12, reacted: true, reply_count: 6, belt: 'green', family_name: 'Al-Noor', saved: false,
  newest_reply: { author: 'Bilal', body: 'Maa shaa Allaah!' },
};

describe('RANT-LINKEDIN: the counts line', () => {
  it('RANT-LINKEDIN: "You and N others" once she has reacted, the count otherwise', () => {
    expect(reactionLine('rant', 12, true)).toBe('You and 11 others felt this');
    expect(reactionLine('dua', 2, true)).toBe('You and 1 other said Ameen');
    expect(reactionLine('wins', 1, true)).toBe('You said Maa shaa Allaah');
    expect(reactionLine('deeds', 3, false)).toBe('3 people tried this');
  });

  it('RANT-LINKEDIN: the meta line is belt, family and time, and time alone when anonymous', () => {
    const now = Date.parse(post.created_at) + 2 * 3_600_000;
    expect(postMeta(post, now)).toEqual(['Green belt · Al-Noor family', '2h · Only members see this']);
    expect(postMeta({ ...post, author: null, anonymous: true }, now)).toEqual(['2h · Only members see this']);
  });
});

describe('RANT-LINKEDIN: the post card', () => {
  it('RANT-LINKEDIN: shows the tag, the counts, the four buttons and the newest reply', () => {
    render(<MemoryRouter><FeedCard post={post} write={vi.fn(async () => {})} /></MemoryRouter>);
    const card = within(screen.getByRole('article'));
    expect(card.getByText('Win')).toBeTruthy();
    expect(card.getByText('You and 11 others said Maa shaa Allaah')).toBeTruthy();
    expect(card.getByRole('button', { name: '6 comments' })).toBeTruthy();
    for (const name of ['Maa shaa Allaah', 'Comment', 'Share', 'Save']) expect(card.getByRole('button', { name })).toBeTruthy();
    expect(card.getByText('Maa shaa Allaah!')).toBeTruthy();
  });

  it('RANT-LINKEDIN: Save toggles through toggle_post_save', async () => {
    const write = vi.fn(async () => {});
    render(<MemoryRouter><FeedCard post={post} write={write} /></MemoryRouter>);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(write).toHaveBeenCalledWith('toggle_post_save', { p_post: 'p1' });
    expect(await screen.findByText('Saved. Find it in Saved posts.')).toBeTruthy();
  });

  it('RANT-LINKEDIN: a long post shows 6 lines with "…see more", which opens in place', async () => {
    const big = { ...post, body: 'Line\n'.repeat(30) };
    const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollHeight');
    Object.defineProperty(HTMLElement.prototype, 'scrollHeight', { configurable: true, get() { return 400; } });
    try {
      render(<MemoryRouter><FeedCard post={big} write={vi.fn(async () => {})} /></MemoryRouter>);
      await userEvent.click(await screen.findByRole('button', { name: '… see more' }));
      expect(screen.queryByRole('button', { name: '… see more' })).toBeNull();
    } finally {
      if (original) Object.defineProperty(HTMLElement.prototype, 'scrollHeight', original);
    }
  });

  it('measures again when the font arrives late, so a cut post always has "…see more"', async () => {
    const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollHeight');
    const fonts = new EventTarget();
    let height = 0;
    Object.defineProperty(HTMLElement.prototype, 'scrollHeight', { configurable: true, get() { return height; } });
    Object.defineProperty(document, 'fonts', { configurable: true, value: fonts });
    try {
      render(<MemoryRouter><FeedCard post={post} write={vi.fn(async () => {})} /></MemoryRouter>);
      expect(screen.queryByRole('button', { name: '… see more' })).toBeNull();
      height = 400; // the real font breaks the words into more lines
      act(() => { fonts.dispatchEvent(new Event('loadingdone')); });
      expect(screen.getByRole('button', { name: '… see more' })).toBeTruthy();
    } finally {
      Reflect.deleteProperty(document, 'fonts');
      if (original) Object.defineProperty(HTMLElement.prototype, 'scrollHeight', original);
      else Reflect.deleteProperty(HTMLElement.prototype, 'scrollHeight');
    }
  });
});

describe('RANT-LINKEDIN: the feed', () => {
  const feed = { posts: [post], more: false, can_moderate: false, prompt: '' };

  it('RANT-LINKEDIN: the start-a-post card asks by name and opens the composer on a kind', async () => {
    const onCompose = vi.fn();
    render(<MemoryRouter><FeedView kind="all" me={{ firstName: 'Aisha', initials: 'A' }} onCompose={onCompose}
      feed={feed} write={vi.fn(async () => {})} page={1} onPage={() => {}} /></MemoryRouter>);
    const start = within(screen.getByRole('region', { name: 'Start a post' }));
    await userEvent.click(start.getByRole('button', { name: 'Share with WMT, Aisha' }));
    expect(onCompose).toHaveBeenLastCalledWith(undefined); // N-42: no type picked yet
    await userEvent.click(start.getByRole('button', { name: "Du'a" }));
    expect(onCompose).toHaveBeenLastCalledWith('dua');
    await userEvent.click(start.getByRole('button', { name: 'Add photos' }));
    expect(onCompose).toHaveBeenLastCalledWith('rant'); // only a rant holds photos
  });

  it('N-05: an empty wall offers to write its first post, of its own kind', async () => {
    const onCompose = vi.fn();
    render(<MemoryRouter><FeedView kind="dua" me={{ firstName: 'Aisha', initials: 'A' }} onCompose={onCompose}
      feed={{ ...feed, posts: [] }} write={vi.fn(async () => {})} page={1} onPage={() => {}} /></MemoryRouter>);
    await userEvent.click(screen.getByRole('button', { name: 'Write the first post' }));
    expect(onCompose).toHaveBeenLastCalledWith('dua');
  });

  const answer = (news: PhotoPost[] = []) => rpc.mockImplementation((name: string, args: { p_kind: string }) =>
    Promise.resolve({ data: name === 'community_feed' ? (args.p_kind === 'announcement' ? { ...feed, posts: news } : feed) : null, error: null }));
  const askedFor = (kind: string) => rpc.mock.calls.some(([n, a]) => n === 'community_feed' && (a as { p_kind: string }).p_kind === kind);

  it('COMMUNITY-LOOK: the tabs (Rants after Feed, RANTS-PAGE), and Feed opens on All with the kinds as filters', async () => {
    answer();
    renderApp('/community', { spaces: [TEST_SPACE] });
    const tabs = await screen.findByRole('tablist', { name: 'Community sections' });
    expect(within(tabs).getAllByRole('tab').map((t) => t.textContent)).toEqual(['Feed', 'Rants', 'Family', 'Voice notes', 'Seasons']);
    expect(within(tabs).getByRole('tab', { name: 'Feed' }).getAttribute('aria-selected')).toBe('true');
    const kinds = within(screen.getByRole('group', { name: 'Kind of post' }));
    expect(kinds.getAllByRole('button').map((b) => b.textContent)).toEqual(['All', 'Rants', "Du'a", 'Wins', 'Deeds']);
    expect(kinds.getByRole('button', { name: 'All' }).getAttribute('aria-pressed')).toBe('true');
    await waitFor(() => expect(askedFor('all')).toBe(true));
    await userEvent.click(kinds.getByRole('button', { name: 'Wins' }));
    await waitFor(() => expect(askedFor('wins')).toBe(true));
    expect(screen.getByRole('link', { name: 'Saved posts' }).getAttribute('href')).toBe('/community/saved');
  });

  it('RANTS-PAGE: ?tab=rant opens the Rants tab, with Let it out and only rants', async () => {
    answer();
    renderApp('/community?tab=rant', { spaces: [TEST_SPACE] });
    const tabs = await screen.findByRole('tablist', { name: 'Community sections' });
    expect(within(tabs).getByRole('tab', { name: 'Rants' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('heading', { name: 'Let it out' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Record a voice rant' }).getAttribute('href')).toBe('/community/new?kind=rant&start=voice');
    expect(screen.queryByRole('group', { name: 'Kind of post' })).toBeNull();
    await waitFor(() => expect(askedFor('rant')).toBe(true));
  });

  it('COMMUNITY-LOOK: an old link to one kind still opens it, under Feed', async () => {
    answer();
    renderApp('/community?tab=dua', { spaces: [TEST_SPACE] });
    expect((await screen.findByRole('tab', { name: 'Feed' })).getAttribute('aria-selected')).toBe('true');
    expect(within(screen.getByRole('group', { name: 'Kind of post' })).getByRole('button', { name: "Du'a" }).getAttribute('aria-pressed')).toBe('true');
    await waitFor(() => expect(askedFor('dua')).toBe(true));
  });

  it('COMMUNITY-LOOK: the newest announcement is pinned and opens them all', async () => {
    answer([{ ...post, id: 'n1', kind: 'announcement', body: 'Goal-Setting Night, Wed 30 Dec\nCome early.' }]);
    renderApp('/community', { spaces: [TEST_SPACE] });
    const pinned = await screen.findByRole('link', { name: /Goal-Setting Night, Wed 30 Dec$/ });
    expect(pinned.getAttribute('href')).toBe('/community?tab=announcement');
    await userEvent.click(pinned);
    expect(await screen.findByRole('heading', { name: 'Announcements' })).toBeTruthy();
    expect(await screen.findByText(/Come early/)).toBeTruthy();
  });

  it('COMMUNITY-LOOK: earlier and newer posts are one tap each, only when there are some', async () => {
    const onPage = vi.fn();
    const view = (page: number, more: boolean) => <MemoryRouter><FeedView feed={{ ...feed, more }} write={vi.fn(async () => {})} page={page} onPage={onPage} /></MemoryRouter>;
    const { rerender } = render(view(1, true));
    expect(screen.queryByRole('button', { name: 'See newer posts' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'See earlier posts' }));
    expect(onPage).toHaveBeenLastCalledWith(2);
    rerender(view(2, false));
    expect(screen.queryByRole('button', { name: 'See earlier posts' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'See newer posts' }));
    expect(onPage).toHaveBeenLastCalledWith(1);
  });

  it('RANT-LINKEDIN: Saved posts lists what she saved, or says how to save', () => {
    const { unmount } = render(<MemoryRouter><SavedView posts={[{ ...post, saved: true }]} write={vi.fn(async () => {})} /></MemoryRouter>);
    expect(screen.getByRole('heading', { level: 1, name: 'Saved posts' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Saved' })).toBeTruthy();
    unmount();
    render(<MemoryRouter><SavedView posts={[]} write={vi.fn(async () => {})} /></MemoryRouter>);
    expect(screen.getByText('Nothing saved yet. Tap Save on a post to keep it here.')).toBeTruthy();
  });
});
