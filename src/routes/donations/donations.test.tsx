import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it } from 'vitest';
import { dueBy, type DonationData } from '../../lib/missedDonations';
import { DonationHistoryView } from './History';
import { DonationSectionView } from './DonationSection';

afterEach(cleanup);

it('shows the three confirmed periods and gives an unpaid donation its own proof link', async () => {
  const user = userEvent.setup();
  const data: DonationData = {
    today: '2026-12-03', time_zone: 'Africa/Lagos',
    periods: { today: { amount: '0', count: 0 }, month: { amount: '1000000', count: 2 }, all: { amount: '2000000', count: 4 } },
    unpaid: { id: 'pending', day: '2026-12-02', due_at: '2026-12-05T22:00:00Z', amount_kobo: 500000, status: 'open', proof_date: null },
    awaiting: 1, history: [], more: false,
  };
  render(<MemoryRouter><DonationSectionView data={data} history="/grow/money/donations"
    upload={(id) => '/today/item/' + id + '?from=money'} /></MemoryRouter>);
  expect(screen.getByRole('status').textContent).toContain('₦10,000');
  await user.click(screen.getByRole('radio', { name: 'Today' }));
  expect(screen.getByRole('status').textContent).toContain('₦0');
  await user.click(screen.getByRole('radio', { name: 'All time' }));
  expect(screen.getByRole('status').textContent).toContain('₦20,000');
  expect(screen.getByRole('link', { name: 'I’ve paid: add proof' }).getAttribute('href')).toBe('/today/item/pending?from=money');
  expect(screen.getByText('Give ₦5,000 to a charity of your choice, then send your proof.')).toBeTruthy();
});

it('M-43: the deadline is a day, with the hour when the day alone would mislead, and never later than it is', () => {
  const at = (iso: string) => new Date(iso);
  const now = at('2026-12-20T09:00:00Z');
  expect(dueBy(at('2026-12-22T22:00:00Z'), 'Africa/Lagos', now)).toBe('due by Tue 22 Dec');
  expect(dueBy(at('2026-12-22T02:06:00Z'), 'Africa/Lagos', now)).toBe('due by Tue 22 Dec, 3:00am');
  expect(dueBy(at('2026-12-20T22:00:00Z'), 'Africa/Lagos', now)).toBe('due by 11:00pm today');
  expect(dueBy(at('2026-12-20T09:40:00Z'), 'Africa/Lagos', now)).toBe('due by 10:40am today');
  expect(dueBy(at('2026-12-19T22:00:00Z'), 'Africa/Lagos', now)).toBe('was due Sat 19 Dec');
  // The member's day, not the phone's.
  expect(dueBy(at('2026-12-20T22:30:00Z'), 'Asia/Dubai', now)).toBe('due by Mon 21 Dec, 2:00am');
});

it('M-43: a donation that still needs proof opens the proof step from its history', () => {
  const item = { id: 'pending', day: '2026-12-02', due_at: '2026-12-05T22:00:00Z', amount_kobo: 500000, status: 'open' as const, proof_date: null };
  const none = { amount: '0', count: 0 };
  render(<MemoryRouter><DonationHistoryView page={1} onPage={() => {}} back="/grow/money" upload={(id) => '/today/item/' + id}
    data={{ today: '2026-12-03', time_zone: 'Africa/Lagos', periods: { today: none, month: none, all: none }, unpaid: item, awaiting: 0, more: false,
      history: [item, { ...item, id: 'done', status: 'confirmed', proof_date: '2026-12-03' }] }} /></MemoryRouter>);
  const links = screen.getAllByRole('link');
  expect(links).toHaveLength(1);
  expect(links[0]!.getAttribute('href')).toBe('/today/item/pending');
  expect(links[0]!.textContent).toContain('Proof needed');
});
