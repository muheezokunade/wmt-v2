import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AskForMoreTime } from '../../components/extensions/AskForMoreTime';
import * as extensions from '../../lib/extensions';
import * as membership from '../../lib/membership';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

vi.mock('../../lib/extensions', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/extensions')>();
  return { ...real, requestExtension: vi.fn().mockResolvedValue('req-1'), decideExtension: vi.fn().mockResolvedValue(undefined) };
});
afterEach(() => vi.clearAllMocks());

const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
const PLAN = { amount_kobo: 500000, currency: 'NGN', interval_months: 1, trial_days: 10 };
const request = (over: Partial<extensions.SpaceExtension> = {}): extensions.SpaceExtension => ({
  id: 'r1', user_id: 'u1', kind: 'donation', reason: 'Salary comes on Friday', deadline: inDays(1), status: 'pending',
  new_due_at: null, note: null, created_at: inDays(-0.1), decided_at: null, member: { first_name: 'Halimah', time_zone: 'Africa/Lagos' }, ...over,
});

describe('Ask for more time (D-20)', () => {
  it('a member in a renewal grace asks with a reason; then sees it is waiting for the owner', async () => {
    const user = userEvent.setup();
    const view = renderApp('/you/membership');
    view.queryClient.setQueryData(membership.membershipKey(TEST_SPACE.id, TEST_USER.id), {
      subscription: { id: 's1', status: 'past_due', trial_ends_at: null, current_period_end: inDays(-2), next_charge_at: inDays(1), grace_ends_at: inDays(3) },
      plan: PLAN, card: null, payments: [],
    });
    view.queryClient.setQueryData(extensions.myExtensionKey('s1'), null);
    await user.click(await screen.findByRole('button', { name: 'Ask for more time' }));
    const send = screen.getByRole('button', { name: 'Send request' });
    expect((send as HTMLButtonElement).disabled).toBe(true);
    // WHATS-THIS (Dec-35): who decides, from today's rule (Dec-52).
    await user.click(screen.getByRole('button', { name: 'About Why do you need more time?' }));
    expect(screen.getByRole('dialog', { name: 'Why do you need more time?' }).textContent).toMatch(/Only the owner decides, and if they agree, they pick the new date/);
    await user.click(screen.getByRole('button', { name: 'Got it' }));
    await user.type(screen.getByLabelText('Why do you need more time?'), 'My card was replaced');
    vi.mocked(extensions.requestExtension).mockImplementation(async () => {
      view.queryClient.setQueryData(extensions.myExtensionKey('s1'), request({ kind: 'renewal', deadline: inDays(3) }));
      return 'req-1';
    });
    await user.click(send);
    expect(extensions.requestExtension).toHaveBeenCalledWith('renewal', 's1', 'My card was replaced');
    expect(await screen.findByText('You asked for more time. The owner will answer before the deadline.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ask for more time' })).toBeNull();
  });

  it('shows an approved request with the owner\'s note, and the renewal\'s new due date', async () => {
    const view = renderApp('/you/membership');
    view.queryClient.setQueryData(membership.membershipKey(TEST_SPACE.id, TEST_USER.id), {
      subscription: { id: 's1', status: 'active', trial_ends_at: null, current_period_end: inDays(-2), next_charge_at: inDays(5) },
      plan: PLAN, card: null, payments: [],
    });
    view.queryClient.setQueryData(extensions.myExtensionKey('s1'),
      request({ kind: 'renewal', status: 'approved', new_due_at: inDays(5), note: 'Thank you for asking' }));
    expect(await screen.findByText(/More time given: now due .*“Thank you for asking”/)).toBeTruthy();
    // The period is over but the renewal was moved: the line says when it is due, not "Paid until" a past date.
    expect(screen.getByText(/You have until .* to pay\./)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ask for more time' })).toBeTruthy();
  });

  it('a declined request says the deadline stands; past the deadline there is no button', async () => {
    const view = renderApp('/you/membership');
    view.queryClient.setQueryData(membership.membershipKey(TEST_SPACE.id, TEST_USER.id), {
      subscription: { id: 's1', status: 'past_due', trial_ends_at: null, current_period_end: inDays(-6), next_charge_at: null, grace_ends_at: inDays(-0.1) },
      plan: PLAN, card: null, payments: [],
    });
    view.queryClient.setQueryData(extensions.myExtensionKey('s1'), request({ kind: 'renewal', status: 'declined', deadline: inDays(-0.1), note: 'Please pay' }));
    expect(await screen.findByText(/declined\. It was due .*“Please pay”/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ask for more time' })).toBeNull();
  });
});

describe('More time on one thing (D-20)', () => {
  const show = (client: QueryClient, onDecided = vi.fn()) => {
    render(<QueryClientProvider client={client}><AskForMoreTime kind="donation" target="i1" deadline={inDays(1)} timeZone="Africa/Lagos" onDecided={onDecided} /></QueryClientProvider>);
    return onDecided;
  };
  const client = () => new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  const ask = () => screen.queryByRole('button', { name: 'Ask for more time' });

  it('doesn’t offer the button before it knows whether she has asked', async () => {
    let answer: (r: extensions.ExtensionRequest | null) => void = () => undefined;
    const qc = client();
    void qc.fetchQuery({ queryKey: extensions.myExtensionKey('i1'), queryFn: () => new Promise<extensions.ExtensionRequest | null>((resolve) => { answer = resolve; }) });
    show(qc);
    expect(ask()).toBeNull();
    act(() => answer(null));
    expect(await screen.findByRole('button', { name: 'Ask for more time' })).toBeTruthy();
  });

  it('shows the owner’s answer when it comes, and loads the new deadline once', async () => {
    const qc = client();
    qc.setQueryData(extensions.myExtensionKey('i1'), request());
    const onDecided = show(qc);
    expect(screen.getByText(/You asked for more time/)).toBeTruthy();
    expect(onDecided).not.toHaveBeenCalled();
    act(() => { qc.setQueryData(extensions.myExtensionKey('i1'), request({ status: 'approved', new_due_at: inDays(4) })); });
    expect(await screen.findByText(/More time given: now due/)).toBeTruthy();
    expect(onDecided).toHaveBeenCalledTimes(1);
  });

  it('says nothing about a request that closed by itself, and lets her ask again', () => {
    const qc = client();
    qc.setQueryData(extensions.myExtensionKey('i1'), request({ status: 'closed' }));
    show(qc);
    expect(screen.queryByRole('status')).toBeNull();
    expect(ask()).toBeTruthy();
  });
});

describe('Extensions for the owner (D-20)', () => {
  it('the owner approves with a new date and a note, or declines', async () => {
    const user = userEvent.setup();
    const view = renderApp('/admin/extensions', { spaces: [{ ...TEST_SPACE, role: 'owner' }] });
    view.queryClient.setQueryData(extensions.spaceExtensionsKey(TEST_SPACE.id), [request(), request({ id: 'r2', kind: 'renewal', member: { first_name: 'Tunde', time_zone: 'Africa/Lagos' } })]);
    const halimah = within(await screen.findByRole('region', { name: 'Halimah: Missed-day donation' }));
    expect(halimah.getByText('“Salary comes on Friday”')).toBeTruthy();
    const date = halimah.getByLabelText('New due date') as HTMLInputElement;
    expect(date.min).toBe(date.value);
    await user.clear(date);
    await user.type(date, '2027-01-15');
    expect(halimah.getByText('Fri 15 Jan')).toBeTruthy(); // N-113: the field shows no weekday
    await user.type(halimah.getByLabelText('Note to Halimah (optional)'), 'Thank you');
    await user.click(halimah.getByRole('button', { name: 'Approve' }));
    expect(extensions.decideExtension).toHaveBeenCalledWith('r1', true, '2027-01-15', 'Thank you');
    const tunde = within(screen.getByRole('region', { name: 'Tunde: Membership renewal' }));
    await user.click(tunde.getByRole('button', { name: 'Decline' }));
    expect(document.activeElement).toBe(tunde.getByLabelText(/^Tell .* why$/)); // the cursor is where the reason goes
    // N-113: nothing is sent on that tap; a "no" needs a reason first.
    expect(extensions.decideExtension).toHaveBeenCalledTimes(1);
    const send = tunde.getByRole('button', { name: 'Decline the request' }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    await user.click(tunde.getByRole('button', { name: 'Go back' }));
    expect(tunde.getByRole('button', { name: 'Approve' })).toBeTruthy();
    await user.click(tunde.getByRole('button', { name: 'Decline' }));
    await user.type(tunde.getByLabelText('Tell Tunde why'), 'Please pay this week');
    await user.click(send.isConnected ? send : tunde.getByRole('button', { name: 'Decline the request' }));
    expect(extensions.decideExtension).toHaveBeenLastCalledWith('r2', false, expect.any(String), 'Please pay this week');
  });

  it('P-43: the owner’s note is on its own line in the history', async () => {
    const view = renderApp('/admin/extensions', { spaces: [{ ...TEST_SPACE, role: 'owner' }] });
    view.queryClient.setQueryData(extensions.spaceExtensionsKey(TEST_SPACE.id), [request({ status: 'declined', note: 'Please pay this week' })]);
    const note = await screen.findByText('“Please pay this week”');
    expect(note.closest('[class*="said"]')).toBeTruthy();
    expect(note.parentElement?.textContent).not.toContain('·');
    expect(screen.getByText('Declined').className).toContain('chipBad');
  });

  it('an admin sees the requests but cannot decide', async () => {
    const view = renderApp('/admin/extensions', { spaces: [{ ...TEST_SPACE, role: 'admin' }] });
    view.queryClient.setQueryData(extensions.spaceExtensionsKey(TEST_SPACE.id), [request()]);
    expect(await screen.findByText('Halimah asks for more time')).toBeTruthy();
    expect(screen.getByText('Only the group owner can decide.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
  });
});
