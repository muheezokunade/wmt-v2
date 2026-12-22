import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FeedCard, type PhotoPost } from './Feed';

let frames: { el: Element; show: () => void }[] = [];
beforeEach(() => {
  frames = [];
  vi.stubGlobal('IntersectionObserver', class {
    constructor(private tell: (entries: { isIntersecting: boolean; intersectionRatio: number }[]) => void) {}
    observe(el: Element) { frames.push({ el, show: () => this.tell([{ isIntersecting: true, intersectionRatio: 0.2 }]) }); }
    disconnect() {}
  });
  URL.createObjectURL = vi.fn(() => 'blob:sample');
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const rant: PhotoPost = {
  id: 'p', kind: 'rant', author: 'Aisha', anonymous: false, family: false, body: 'The view tonight', attachment: 'post_image', images: 2,
  created_at: new Date(Date.now() - 3_700_000).toISOString(), me: false, followed: false, reaction_count: 14, reacted: false, reply_count: 5,
};
const show = (post: PhotoPost, loadMedia = vi.fn(async () => new Blob(['x']))) => {
  render(<MemoryRouter><FeedCard post={post} write={vi.fn(async () => {})} loadMedia={loadMedia} /></MemoryRouter>);
  return loadMedia;
};

it('loads each photo by itself, and only once its own frame is on screen', async () => {
  const load = show(rant);
  expect(screen.queryByRole('button', { name: /show|load/i })).toBeNull();
  expect(load).not.toHaveBeenCalled();
  act(() => frames[0]!.show());
  expect(await screen.findByRole('img', { name: 'Photo 1 of 2' })).toBeTruthy();
  expect(load.mock.calls).toEqual([['p', 0]]);
  act(() => frames[1]!.show());
  expect(await screen.findByRole('img', { name: 'Photo 2 of 2' })).toBeTruthy();
  expect(load.mock.calls).toEqual([['p', 0], ['p', 1]]);
});

it('says so in the frame when a photo fails, and tries again', async () => {
  const load = show({ ...rant, images: 1 }, vi.fn(async () => new Blob(['x'])).mockRejectedValueOnce(new Error('offline')));
  act(() => frames[0]!.show());
  expect(await screen.findByText('This attachment couldn’t be opened.')).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(screen.getByRole('img', { name: 'Photo attached to this Rant' })).toBeTruthy());
  expect(load).toHaveBeenCalledTimes(2);
});

it('COMMUNITY-MOCKUP: a photo post reads like Instagram: photo, icons, the count in bold, then the caption and comments', () => {
  show(rant);
  const post = within(screen.getByRole('article'));
  expect(post.getByText('14 people felt this')).toBeTruthy();
  expect(post.getByText('1h · Only members see this')).toBeTruthy();
  expect(post.getByRole('button', { name: 'View all 5 comments' })).toBeTruthy();
  for (const name of ['Felt this', 'Comment', 'Share']) expect(post.getByRole('button', { name })).toBeTruthy();
  // The caption starts with the author's name, in bold, and comes after the photos and the icons.
  const caption = post.getByText('The view tonight');
  expect(caption.querySelector('b')?.textContent?.trim()).toBe('Aisha');
  const article = screen.getByRole('article');
  const order = [article.querySelector('[aria-roledescription="carousel"]'), post.getByRole('button', { name: 'Felt this' }), caption];
  for (let i = 1; i < order.length; i++) expect(order[i - 1]!.compareDocumentPosition(order[i]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(post.getByRole('button', { name: 'Save' }).getAttribute('aria-pressed')).toBe('false');
  cleanup();
  show({ ...rant, belt: 'yellow', family_name: 'Falah family', saved: true, newest_reply: { author: 'Yusuf', body: 'Ameen' } });
  expect(screen.getByText('Yellow belt · Falah family')).toBeTruthy();
  expect(screen.getByText('Ameen')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Saved' }).getAttribute('aria-pressed')).toBe('true');
});

it('never names the family or belt next to an anonymous post', () => {
  show({ ...rant, author: null, anonymous: true, family_name: 'Falah family', belt: 'yellow' });
  expect(screen.queryByText(/Falah|belt/)).toBeNull();
  expect(screen.getAllByText('Anonymous member').length).toBeGreaterThan(0);
});

it('a Rant without photos is the LinkedIn card: its words in a paragraph, the counts line and worded buttons', () => {
  show({ ...rant, attachment: null, images: 0 });
  expect(screen.queryByRole('img')).toBeNull();
  expect(screen.getByText('The view tonight').tagName).toBe('P');
  expect(screen.getByText('The view tonight').querySelector('b')).toBeNull();
  expect(screen.getByRole('button', { name: '5 comments' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Felt this' }).textContent).toBe('Felt this');
});

it('COMMUNITY-MOCKUP: an anonymous photo post keeps the caption anonymous too', () => {
  show({ ...rant, author: null, anonymous: true });
  expect(screen.getByText('The view tonight').querySelector('b')?.textContent?.trim()).toBe('Anonymous member');
  expect(screen.queryByText(/Aisha/)).toBeNull();
});
