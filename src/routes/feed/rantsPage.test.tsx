import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { commentTime, frameShape } from '../../lib/commentTime';
import { RantCardView, RantComment } from './RantCard';
import type { FeedPost } from '../../lib/postMeta';

const NOW = Date.parse('2026-12-25T12:00:00Z');
const at = (min: number) => new Date(NOW - min * 60_000).toISOString();

describe('RANTS-PAGE: a comment’s time', () => {
  it('is short on screen and whole for a screen reader', () => {
    const tz = 'Africa/Lagos';
    expect(commentTime(at(0), NOW, tz).short).toBe('Just now');
    expect(commentTime(at(52), NOW, tz).short).toBe('52m');
    expect(commentTime(at(120), NOW, tz).short).toBe('2h');
    expect(commentTime(at(60 * 20), NOW, tz).short).toBe('Yesterday');
    expect(commentTime(at(60 * 24 * 3), NOW, tz).short).toBe('22 Dec');
    expect(commentTime('2026-12-24T20:30:00Z', NOW, tz).full).toBe('Thursday, 24 December 2026, 9:30pm');
  });
  it('holds a photo between 1.91:1 and 4:5; an older photo is 4:5', () => {
    expect(frameShape({ w: 1200, h: 700 })).toBeCloseTo(1200 / 700);
    expect(frameShape({ w: 3000, h: 1000 })).toBe(1.91);
    expect(frameShape({ w: 600, h: 1300 })).toBe(0.8);
    expect(frameShape(undefined)).toBe(0.8);
  });
});

const post = (extra: Partial<FeedPost> = {}): FeedPost => ({
  id: 'p', kind: 'rant', author: 'Anonymous', anonymous: true, family: false, created_at: at(52), body: 'Made-up words.',
  me: false, followed: false, reaction_count: 18, reacted: true, reply_count: 0, share_count: 2, ...extra,
});

describe('RANTS-PAGE: the card', () => {
  it('says the counts, shows none for zero, and never names an unnamed writer', async () => {
    const onLike = vi.fn();
    render(<RantCardView post={post()} onLike={onLike} onComment={vi.fn()} onShare={vi.fn()} onSave={vi.fn()} onMore={vi.fn()} />);
    const like = screen.getByRole('button', { name: 'Like, 18 likes' });
    expect(like.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Comment, 0 comments' }).textContent).toBe('');
    expect(screen.getByRole('button', { name: 'Share, 2 shares' }).textContent).toBe('2');
    expect(screen.getByText('Anonymous member')).toBeTruthy();
    expect(screen.queryByText(/RANT/)).toBeNull();
    await userEvent.click(like);
    expect(onLike).toHaveBeenCalled();
  });
  it('a comment: its likes, and ⋯ only on your own', () => {
    const { rerender } = render(<RantComment reply={{ author: 'Halimah', body: 'Made-up.', created_at: at(40), like_count: 5, liked: true }} onLike={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Like Halimah’s comment, 5 likes' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByRole('button', { name: 'More options for your comment' })).toBeNull();
    rerender(<RantComment reply={{ author: 'Anonymous', body: 'Made-up.', me: true, like_count: 0 }} onLike={vi.fn()} onMore={vi.fn()} />);
    expect(screen.getByText('Anonymous member')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'More options for your comment' })).toBeTruthy();
  });
});
