import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import type { PostDetail } from '../../lib/community';
import { DetailView } from './Pages';

// HOURLY-LIMIT: the 61st comment in an hour is refused, says why, and keeps what was typed.
it('says it’s a lot for one hour, and keeps the words', async () => {
  const user = userEvent.setup();
  const post = { id: 'p', kind: 'wins', body: 'A win', author: 'Hafsa', author_id: 'h', anonymous: false, family: false, created_at: '2027-01-03T09:00:00Z', reactions: 0, replies: 0 };
  const write = vi.fn(async () => { throw new Error('too_many'); });
  render(<MemoryRouter><DetailView detail={{ post, replies: [] } as unknown as PostDetail} write={write} initials="AB" /></MemoryRouter>);
  const box = screen.getByRole('textbox') as HTMLTextAreaElement;
  await user.type(box, 'Comment sixty-one');
  await user.click(screen.getByRole('button', { name: /send|post comment/i }));
  expect((await screen.findByRole('alert')).textContent).toBe('That’s a lot in one hour. Try again a little later.');
  expect(box.value).toBe('Comment sixty-one');
});
