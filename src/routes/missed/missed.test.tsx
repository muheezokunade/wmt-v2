import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as missed from '../../lib/missed';
import { TEST_USER, renderApp } from '../../test/renderApp';

vi.mock('../../lib/missed', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/missed')>();
  return { ...real, bailOutMissItem: vi.fn().mockResolvedValue(50), submitMissItem: vi.fn().mockResolvedValue(undefined) };
});
afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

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
    expect(missed.missCard([item()], 'Africa/Lagos', NOW)?.text).toBe('You missed yesterday. Send your voice note by 9:00am today.');
    expect(
      missed.missCard([item({ kind: 'buddy_note', member_id: 'u2', min_seconds: 120, member: { first_name: 'Yusuf', gender: 'brother' } })], 'Africa/Lagos', NOW)?.text,
    ).toBe('Yusuf missed yesterday. Send him a voice note by 9:00am today.');
    // From the close until midnight, it's still today.
    expect(missed.missCard([item({ due_at: '2027-03-12T08:00:00Z', day: '2027-03-11' })], 'Africa/Lagos', Date.parse('2027-03-11T22:20:00Z'))?.text).toBe('You missed today. Send your voice note by 9:00am tomorrow.');
    // Further back, it names the day.
    expect(missed.missCard([item({ day: '2027-03-08' })], 'Africa/Lagos', NOW)?.text).toBe('You missed on Mon 8 Mar. Send your voice note by 9:00am today.');
    expect(
      missed.missCard([item({ kind: 'donation', min_seconds: null, amount_kobo: 500000, due_at: '2027-03-13T22:00:00Z' })], 'Africa/Lagos', NOW)?.text,
    ).toBe('Give ₦5,000 to a charity and upload the proof by 11:00pm Sat 13 Mar.');
    const later = Date.parse('2027-03-11T08:30:00Z');
    expect(missed.missCard([item()], 'Africa/Lagos', later)).toMatchObject({ text: 'Your voice note for Wed 10 Mar is overdue. Send it to tick again.', blocked: true });
    expect(missed.missCard([item({ status: 'submitted' })], 'Africa/Lagos', NOW)).toBeNull();
    expect(missed.missCard([item({ note: 'Too quiet.' })], 'Africa/Lagos', NOW)?.text).toBe('An admin asked you to send it again: Too quiet.');
  });

  it('doesn’t pause ticking while a pardon is being decided', () => {
    const later = Date.parse('2027-03-11T08:30:00Z');
    const held = item({ held: true });
    expect(missed.missCard([held], 'Africa/Lagos', later)).toMatchObject({ text: 'Your pardon is being decided. You can keep ticking until then.', label: 'Send voice note', blocked: false });
    // Something else that is overdue still pauses it, and is the one shown.
    expect(missed.missCard([held, item({ id: 'i2', day: '2027-03-09' })], 'Africa/Lagos', later)).toMatchObject({ to: '/today/item/i2', blocked: true });
    expect(missed.missCard([item({ held: false })], 'Africa/Lagos', later)).toMatchObject({ blocked: true });
  });

  it('shows deadlines on the member’s own clock', () => {
    expect(missed.dueText('2027-03-11T08:00:00Z', 'Africa/Lagos', NOW)).toBe('9:00am today');
    expect(missed.dueText('2027-03-13T22:00:00Z', 'Africa/Lagos', NOW)).toBe('11:00pm Sat 13 Mar');
    expect(missed.naira(500000)).toBe('₦5,000');
  });

  it('M-27: a deadline always has its day, and how long is left', () => {
    expect(missed.dueWhen('2027-03-11T08:00:00Z', 'Africa/Lagos', NOW)).toEqual({ when: 'today, 9:00am', left: 'in 2h 0m' });
    expect(missed.dueWhen('2027-03-11T06:40:00Z', 'Africa/Lagos', NOW)).toEqual({ when: 'today, 7:40am', left: 'in 40m' });
    expect(missed.dueWhen('2027-03-12T08:00:00Z', 'Africa/Lagos', NOW)).toEqual({ when: 'tomorrow, 9:00am', left: '1 day left' });
    expect(missed.dueWhen('2027-03-13T22:00:00Z', 'Africa/Lagos', NOW)).toEqual({ when: 'Sat 13 Mar, 11:00pm', left: '2 days left' });
    expect(missed.dueWhen('2027-03-10T08:00:00Z', 'Africa/Lagos', NOW)).toEqual({ when: 'Wed 10 Mar, 9:00am', left: null });
    // Her own clock: 9am in Lagos is 8am in London, and still "today".
    expect(missed.dueWhen('2027-03-11T08:00:00Z', 'Europe/London', NOW).when).toBe('today, 8:00am');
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
    const view = open(item());
    expect(await screen.findByText('Five things to cover')).toBeTruthy();
    expect(screen.getByText(/I am staying in/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Use 100 coins instead' }));
    expect(missed.bailOutMissItem).not.toHaveBeenCalled();
    await user.click(within(screen.getByRole('dialog', { name: 'Use 100 coins instead?' })).getByRole('button', { name: 'Use 100 coins' }));
    await waitFor(() => expect(missed.bailOutMissItem).toHaveBeenCalledWith('i1'));
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/today'));
  });

  it('M-27, N-23, N-24: the day it’s due, what to say before the recorder, and coins with her balance', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(NOW);
    const view = open(item());
    view.queryClient.setQueryData(['my-day', 'space-wmt', TEST_USER.id], { stats: { coins: 240, xp: 0, streak: 0, best_streak: 0 }, week: { on_track: 0, closed: 0 }, tasks: [] });
    expect(await screen.findByText(/5-minute voice note · due today, 9:00am \(in 2h 0m\)/)).toBeTruthy();
    // The prompts come first, then the recorder (which says this browser can't record, in jsdom); no "Record here".
    const prompts = screen.getByText('Five things to cover');
    const recorder = screen.getByText(/can't record voice notes/);
    expect(prompts.compareDocumentPosition(recorder) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText('Record here')).toBeNull();
    const coins = screen.getByRole('region', { name: 'Or pay with coins' });
    expect(coins.textContent).toContain('You have 240.');
    expect(coins.textContent).toContain('Your own voice note costs 100 coins and the donation 50, as in the rules.');
    expect((within(coins).getByRole('button', { name: 'Use 100 coins instead' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('UX pass: once late, the voice note reads "was due today, 9:00am (overdue)"', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(NOW + 3 * 3_600_000);
    const view = open(item());
    expect(await screen.findByText('5-minute voice note · was due today, 9:00am (overdue)')).toBeTruthy();
    expect(screen.queryByText(/· overdue/)).toBeNull();
    view.unmount();
  });

  it('N-24: with too few coins, the coins button says so and is switched off', async () => {
    const view = open(item());
    view.queryClient.setQueryData(['my-day', 'space-wmt', TEST_USER.id], { stats: { coins: 20, xp: 0, streak: 0, best_streak: 0 }, week: { on_track: 0, closed: 0 }, tasks: [] });
    const coins = await screen.findByRole('region', { name: 'Or pay with coins' });
    await waitFor(() => expect(coins.textContent).toContain('It costs 100 coins. You have 20.'));
    expect((within(coins).getByRole('button', { name: 'Use 100 coins instead' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('a buddy note can’t be bailed out', async () => {
    open(item({ kind: 'buddy_note', member_id: 'u2', min_seconds: 120, member: { first_name: 'Yusuf', gender: 'brother' } }));
    expect(await screen.findByText('Yusuf missed a day')).toBeTruthy();
    expect(screen.getByText("Where you fell short as Yusuf's buddy, and what you'll do differently.")).toBeTruthy();
    expect(screen.queryByRole('button', { name: /coins instead/ })).toBeNull();
  });

  it('takes a donation proof, with a 50-coin bail-out', async () => {
    open(item({ kind: 'donation', min_seconds: null, amount_kobo: 500000, due_at: '2027-03-13T22:00:00Z' }));
    expect(await screen.findByRole('heading', { name: 'Upload the proof' })).toBeTruthy();
    expect(screen.getByText(/WMT never collects or holds this money/)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Send proof' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Use 50 coins instead' })).toBeTruthy();
  });

  it.each([
    ['donation', 'bailed_out', 'Cleared with coins.'],
    ['reflection_note', 'bailed_out', 'Cleared with coins.'],
    ['donation', 'confirmed', 'Confirmed.'],
    ['buddy_note', 'void', 'Waived.'],
  ] as const)('reopening a %s marked %s shows the outcome without submission controls', async (kind, status, outcome) => {
    const buddy = kind === 'buddy_note';
    const view = open(item({ kind, status, member_id: buddy ? 'u2' : TEST_USER.id }));
    await screen.findByText(buddy ? 'Amina missed a day' : 'You missed a day');
    expect(screen.queryByText('Upload the proof')).toBeNull();
    expect(screen.queryByText('Five things to cover')).toBeNull();
    expect(screen.queryByText('What to say')).toBeNull();
    expect(view.container.querySelector('input[type="file"]')).toBeNull();
    expect(screen.queryByRole('button', { name: /coins instead/ })).toBeNull();
    expect(screen.getByText(outcome)).toBeTruthy();
  });

  it('keeps the donation open on cancel or insufficient funds, then returns after one successful retry', async () => {
    const user = userEvent.setup();
    const bail = vi.mocked(missed.bailOutMissItem);
    bail.mockRejectedValueOnce(new Error('not_enough_coins')).mockResolvedValueOnce(50);
    const view = open(item({ kind: 'donation', amount_kobo: 500000, min_seconds: null }));
    const button = await screen.findByRole('button', { name: 'Use 50 coins instead' });
    await user.click(button);
    await user.click(screen.getByRole('button', { name: 'Keep my coins' }));
    expect(bail).not.toHaveBeenCalled();
    await user.click(button);
    await user.click(screen.getByRole('button', { name: 'Use 50 coins' }));
    expect(await screen.findByText("You don't have enough coins for that bail-out.")).toBeTruthy();
    expect(view.router.state.location.pathname).toBe('/today/item/i1');
    await user.click(screen.getByRole('button', { name: 'Use 50 coins' }));
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/today'));
    expect(bail.mock.calls).toEqual([['i1'], ['i1']]);
    expect(missed.submitMissItem).not.toHaveBeenCalled();
  });

  it('once sent, it waits for an admin', async () => {
    open(item({ status: 'submitted', submitted_at: '2027-03-11T06:30:00Z' }));
    expect(await screen.findByText('Sent. An admin will confirm it.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /coins instead/ })).toBeNull();
  });
});

describe('NOTES-ON-WHATSAPP: the words while notes go on WhatsApp, and with the switch back on', () => {
  it('"Send" now, "Record" again with the switch on', () => {
    expect(missed.RECORD_MISS_NOTES).toBe(false);
    expect(missed.noteVerb()).toBe('Send');
    expect(missed.noteVerb(true)).toBe('Record');
  });
});
