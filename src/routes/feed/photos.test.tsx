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

it('puts the words under the photo, with the family and newest reply only when the feed sends them', () => {
  show(rant);
  const post = within(screen.getByRole('article'));
  expect(post.getByText('14 people felt this')).toBeTruthy();
  expect(post.getByText('1 hour ago')).toBeTruthy();
  expect(post.getByText('1h')).toBeTruthy();
  expect(post.getByRole('button', { name: 'View all 5 replies' })).toBeTruthy();
  cleanup();
  show({ ...rant, family_name: 'Falah family', newest_reply: { author: 'Yusuf', body: 'Ameen' } });
  expect(screen.getByText('Falah family · 1h')).toBeTruthy();
  expect(screen.getByText('Ameen')).toBeTruthy();
});

it('never names the family next to an anonymous post', () => {
  show({ ...rant, author: null, anonymous: true, family_name: 'Falah family' });
  expect(screen.queryByText(/Falah/)).toBeNull();
});

it('keeps the tinted card for a Rant without photos', () => {
  show({ ...rant, attachment: null, images: 0 });
  expect(screen.queryByText('1 hour ago')).toBeNull();
  expect(screen.getByText('The view tonight').tagName).toBe('P');
});
