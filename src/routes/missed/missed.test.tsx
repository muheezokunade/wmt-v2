import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as missed from '../../lib/missed';
import { TEST_USER, renderApp } from '../../test/renderApp';

vi.mock('../../lib/missed', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/missed')>();
  return { ...real, bailOutMissItem: vi.fn().mockResolvedValue(50), submitMissItem: vi.fn().mockResolvedValue(undefined) };
});
afterEach(() => vi.clearAllMocks());

const NOW = Date.parse('2027-03-11T06:00:00Z'); // 7am in Lagos
function item(overrides: Partial<missed.MissItem> = {}): missed.MissItem {
  return {
    id: 'i1',
    space_id: 'space-wmt',
    owner_id: TEST_USER.id,
    member_id: TEST_USER.id,
    day: '2027-03-10',
    kind: 'reflection_note',
    due_at: '2027-03-11T08:00:00Z',
    min_seconds: 300,
    amount_kobo: null,
    status: 'open',
    note: null,
    submitted_at: null,
    member: { first_name: 'Amina', gender: 'sister' },
    ...overrides,
  };
}

describe('missed-day wording (D-05)', () => {
  it('puts the most pressing item on the one card', () => {
    expect(missed.missCard([item()], 'Africa/Lagos', NOW)?.text).toBe('You missed yesterday. Record your voice note by 9am.');
    expect(
      missed.missCard([item({ kind: 'buddy_note', member_id: 'u2', min_seconds: 120, member: { first_name: 'Yusuf', gender: 'brother' } })], 'Africa/Lagos', NOW)?.text,
    ).toBe('Yusuf missed yesterday. Send him a voice note by 9am.');
    expect(
      missed.missCard([item({ kind: 'donation', min_seconds: null, amount_kobo: 500000, due_at: '2027-03-13T22:00:00Z' })], 'Africa/Lagos', NOW)?.text,
    ).toBe('Give ₦5,000 to a charity and upload the proof by 11pm Sat 13 Mar.');
    const later = Date.parse('2027-03-11T08:30:00Z');
    expect(missed.missCard([item()], 'Africa/Lagos', later)).toMatchObject({ text: 'Your voice note is overdue. Record it to tick again.', blocked: true });
    expect(missed.missCard([item({ status: 'submitted' })], 'Africa/Lagos', NOW)).toBeNull();
    expect(missed.missCard([item({ note: 'Too quiet.' })], 'Africa/Lagos', NOW)?.text).toBe('An admin asked you to send it again: Too quiet.');
  });

  it('shows deadlines on the member’s own clock', () => {
    expect(missed.dueText('2027-03-11T08:00:00Z', 'Africa/Lagos', NOW)).toBe('9am');
    expect(missed.dueText('2027-03-13T22:00:00Z', 'Africa/Lagos', NOW)).toBe('11pm Sat 13 Mar');
    expect(missed.naira(500000)).toBe('₦5,000');
  });
});

describe('the missed-day item screen (D-05)', () => {
  function open(data: missed.MissItem) {
    const view = renderApp(`/today/item/${data.id}`);
    view.queryClient.setQueryData(['miss-item', data.id], data);
    return view;
  }

  it('records a reflection with the five prompts, and offers a 100-coin bail-out', async () => {
    const user = userEvent.setup();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const view = open(item());
    expect(await screen.findByText('Five things to cover')).toBeTruthy();
    expect(screen.getByText(/I am staying in/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Bail out for 100 coins' }));
    await waitFor(() => expect(missed.bailOutMissItem).toHaveBeenCalledWith('i1'));
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/today'));
  });

  it('a buddy note can’t be bailed out', async () => {
    open(item({ kind: 'buddy_note', member_id: 'u2', min_seconds: 120, member: { first_name: 'Yusuf', gender: 'brother' } }));
    expect(await screen.findByText('Yusuf missed a day')).toBeTruthy();
    expect(screen.getByText("Where you fell short as Yusuf's buddy, and what you'll do differently.")).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Bail out/ })).toBeNull();
  });

  it('takes a donation proof, with a 50-coin bail-out', async () => {
    open(item({ kind: 'donation', min_seconds: null, amount_kobo: 500000, due_at: '2027-03-13T22:00:00Z' }));
    expect(await screen.findByRole('heading', { name: 'Upload the proof' })).toBeTruthy();
    expect(screen.getByText(/WMT never collects or holds this money/)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Send proof' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Bail out for 50 coins' })).toBeTruthy();
  });

  it('once sent, it waits for an admin', async () => {
    open(item({ status: 'submitted', submitted_at: '2027-03-11T06:30:00Z' }));
    expect(await screen.findByText('Sent. An admin will confirm it. Until then it stays on your list.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Bail out/ })).toBeNull();
  });
});
