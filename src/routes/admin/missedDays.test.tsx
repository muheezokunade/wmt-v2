import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as admin from '../../lib/adminMissed';
import { TEST_SPACE, renderApp } from '../../test/renderApp';

vi.mock('../../lib/adminMissed', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/adminMissed')>();
  return { ...real, reviewItem: vi.fn().mockResolvedValue(undefined) };
});
vi.mock('../../lib/files', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/files')>();
  return { ...real, fileLink: vi.fn().mockResolvedValue('https://files.example.test/note.webm') };
});
afterEach(() => vi.clearAllMocks());

const base = {
  member_id: 'm1', day: '2027-03-09', min_seconds: 300, amount_kobo: null, note: null, bailed_at: null, confirmed_at: null,
  owner: { first_name: 'Halimah', time_zone: 'Africa/Lagos' }, member: { first_name: 'Halimah' }, pct: 52,
};
const ITEMS: admin.QueueItem[] = [
  { ...base, id: 'i1', owner_id: 'm1', kind: 'reflection_note', due_at: '2027-03-10T08:00:00Z', status: 'submitted', submitted_at: '2027-03-10T08:40:00Z',
    file_id: 'f1', file: { duration_seconds: 312, mime: 'audio/webm' } },
  { ...base, id: 'i2', owner_id: 'm2', kind: 'buddy_note', min_seconds: 120, due_at: '2020-01-01T08:00:00Z', status: 'open', submitted_at: null,
    file_id: null, file: null, owner: { first_name: 'Zainab', time_zone: 'Africa/Lagos' } },
  { ...base, id: 'i3', owner_id: 'm3', kind: 'donation', min_seconds: null, amount_kobo: 500000, due_at: '2099-01-01T22:00:00Z', status: 'bailed_out',
    submitted_at: null, bailed_at: '2027-03-10T10:00:00Z', file_id: null, file: null, owner: { first_name: 'Kareem', time_zone: 'Africa/Lagos' } },
];

function open(role: 'admin' | 'member' = 'admin') {
  const view = renderApp('/admin/missed-days', { spaces: [{ ...TEST_SPACE, role }] });
  view.queryClient.setQueryData(admin.queueKey(TEST_SPACE.id), { items: ITEMS, blocked3: [{ user_id: 'm2', first_name: 'Zainab' }] });
  return view;
}

describe('Admin missed-day queue (A-01)', () => {
  it('is for owners and admins', async () => {
    open('member');
    expect(await screen.findByText('Only the Space owner and admins can confirm missed-day items.')).toBeTruthy();
  });

  it('shows the tiles and each item where it stands', async () => {
    open();
    expect(await screen.findByText('1 voice note · 0 buddy notes · 0 donations')).toBeTruthy();
    expect(screen.getByText('Zainab · contact them today (DEC-21)')).toBeTruthy();
    expect(screen.getByText('LATE')).toBeTruthy();
    expect(screen.getAllByText('OVERDUE')).toHaveLength(2); // the tile and Zainab's buddy note
    expect(screen.getByText('BAILED OUT')).toBeTruthy();
    expect(screen.getByText(/5:12 recorded · sent 9:40am/)).toBeTruthy();
  });

  it('plays the note and confirms it, or asks again with a note', async () => {
    const user = userEvent.setup();
    open();
    expect(await screen.findByRole('button', { name: 'Play the voice note' })).toBeTruthy();
    const ask = screen.getByRole('button', { name: 'Ask again' }) as HTMLButtonElement;
    expect(ask.disabled).toBe(true);
    await user.type(screen.getByLabelText(/Note to Halimah/), 'We could not hear the second half.');
    await user.click(ask);
    await waitFor(() => expect(admin.reviewItem).toHaveBeenCalledWith('i1', false, 'We could not hear the second half.'));
    await user.click(screen.getByRole('button', { name: /Confirm voice note/ }));
    await waitFor(() => expect(admin.reviewItem).toHaveBeenCalledWith('i1', true, undefined));
  });

  it('knows where an item stands', () => {
    const now = Date.parse('2027-03-10T09:00:00Z');
    expect(admin.itemState({ status: 'open', due_at: '2027-03-10T08:00:00Z', submitted_at: null }, now)).toBe('overdue');
    expect(admin.itemState({ status: 'open', due_at: '2027-03-10T10:00:00Z', submitted_at: null }, now)).toBe('due');
    expect(admin.itemState({ status: 'submitted', due_at: '2027-03-10T08:00:00Z', submitted_at: '2027-03-10T07:00:00Z' }, now)).toBe('to_confirm');
  });
});
