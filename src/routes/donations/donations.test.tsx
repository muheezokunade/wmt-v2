import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it } from 'vitest';
import type { DonationData } from '../../lib/missedDonations';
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
  await user.click(screen.getByRole('button', { name: 'Today' }));
  expect(screen.getByRole('status').textContent).toContain('₦0');
  await user.click(screen.getByRole('button', { name: 'All time' }));
  expect(screen.getByRole('status').textContent).toContain('₦20,000');
  expect(screen.getByRole('link', { name: 'Mark as paid' }).getAttribute('href')).toBe('/today/item/pending?from=money');
});
