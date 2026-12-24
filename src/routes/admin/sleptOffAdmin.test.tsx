import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { sleptOffOutcome, sleptOffUsesKey, type SleptOffUse } from '../../lib/sleptOff';
import { TEST_SPACE, renderApp } from '../../test/renderApp';

const use = (id: string, first_name: string, extra: Partial<SleptOffUse> = {}): SleptOffUse => ({
  id, user_id: id, day: '2026-03-07', used_at: '2026-03-08T23:32:00Z', open_until: '2026-03-09T09:08:00Z', first_name, time_zone: 'Africa/Lagos', status: 'missed', ...extra,
});
function open(uses: SleptOffUse[]) {
  const view = renderApp('/admin/slept-off', { spaces: [{ ...TEST_SPACE, role: 'admin' }] });
  view.queryClient.setQueryData(sleptOffUsesKey(TEST_SPACE.id), uses);
}

describe('Admin: slept-off days (N-115, P-45)', () => {
  it('says who reopened which day, when, and what came of it', async () => {
    open([use('a', 'Halimah', { status: 'met' }), use('b', 'Tunde'), use('c', 'Zainab', { status: null }), use('d', 'Kareem', { open_until: '2099-01-01T10:00:00Z', time_zone: 'Europe/London' })]);
    expect(await screen.findByRole('heading', { name: 'Slept-off days' })).toBeTruthy();
    expect(screen.getByText('Once a month a member can reopen a missed day they slept through.')).toBeTruthy();
    const rows = screen.getAllByRole('listitem').map((li) => within(li));
    expect(rows[0]!.getByText(/^Halimah reopened/).textContent).toBe('Halimah reopened Sat 7 Mar');
    expect(rows[0]!.getByText('Used Mon 9 Mar, 12:32am')).toBeTruthy(); // 12-hour, on the member's clock
    expect(rows[0]!.getByText('Open until 10:08am')).toBeTruthy();
    expect(rows[0]!.getByText('Now on track')).toBeTruthy();
    expect(rows[1]!.getByText('Still missed')).toBeTruthy();
    expect(rows[2]!.queryByText(/Still missed|Now on track/)).toBeNull(); // not known, so not claimed
    expect(rows[3]!.getByText('Used Sun 8 Mar, 11:32pm')).toBeTruthy();
    expect(rows[3]!.getByText('Still open')).toBeTruthy();
  });

  it('explains itself when nobody has used it', async () => {
    open([]);
    expect(await screen.findByText(/Nobody has used it yet\..*Nothing for you to approve\./)).toBeTruthy();
  });

  it('a day on track again is that, even while its window is open', () => {
    expect(sleptOffOutcome({ status: 'perfect', open_until: '2099-01-01T00:00:00Z' })).toBe('on_track');
  });
});
