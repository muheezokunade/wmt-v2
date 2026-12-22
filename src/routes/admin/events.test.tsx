// EVENTS (#27, Reviewer 20 Dec): Admin › Events. List, create and edit, publish or unpublish, close; registrations
// with search and CSV; members see nothing.
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TEST_SPACE, renderApp } from '../../test/renderApp';
import { EventsAdmin, RegistrationsPanel, type EventsActions } from './Events';
import { sampleAdminEvents, sampleRegistrations } from '../dev/eventsFixture';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('../../lib/supabase', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/supabase')>();
  return { ...real, supabase: () => ({ rpc, from: () => ({ select: () => ({ order: () => Promise.resolve({ data: [], error: null }) }) }) }) };
});
afterEach(() => rpc.mockReset());

const actions = (): EventsActions & { save: ReturnType<typeof vi.fn>; set: ReturnType<typeof vi.fn> } => ({ save: vi.fn(async () => undefined), set: vi.fn(async () => undefined) });
const show = (a = actions()) => {
  render(<MemoryRouter><EventsAdmin events={sampleAdminEvents} actions={a}
    registrations={(event) => <RegistrationsPanel title={event.title} data={sampleRegistrations} onExport={() => undefined} />} /></MemoryRouter>);
  return a;
};

describe('EVENTS: Admin › Events', () => {
  it('EVENTS: lists every event with its state, count and actions', () => {
    show();
    const cards = within(screen.getByRole('list', { name: 'Events' })).getAllByRole('listitem');
    expect(cards).toHaveLength(2);
    // N-111: the state in words, and what Publish and Close do, each beside its button.
    expect(within(cards[0]!).getByText('Taking sign-ups')).toBeTruthy();
    expect(within(cards[0]!).getByText('Has a public page')).toBeTruthy();
    expect(within(cards[0]!).getByRole('button', { name: 'Close event' })).toBeTruthy();
    expect(within(cards[0]!).getByText('Stops sign-ups and takes it off the home page')).toBeTruthy();
    expect(within(cards[0]!).getByText('Takes its public page down')).toBeTruthy();
    expect(within(cards[1]!).getByText('Draft')).toBeTruthy();
    expect(within(cards[1]!).getByText('Hidden')).toBeTruthy();
    expect(within(cards[1]!).getByRole('button', { name: 'Publish' })).toBeTruthy();
    expect(within(cards[1]!).getByRole('button', { name: 'Open sign-ups' })).toBeTruthy();
    // Edit and Registrations come first.
    expect(within(cards[0]!).getAllByRole('button').map((b) => b.textContent)).toEqual(['Copy link', 'Edit', 'Registrations', 'Unpublish', 'Close event']);
  });

  it('N-118: a published event links to "View public page"; a hidden one has no page to view', () => {
    show();
    const cards = within(screen.getByRole('list', { name: 'Events' })).getAllByRole('listitem');
    const link = within(cards[0]!).getByRole('link', { name: /^View public page/ });
    expect(link.textContent).toBe('View public page');
    expect(link.getAttribute('href')).toBe('/events/goal-setting-night-2027');
    expect(within(cards[1]!).queryByRole('link')).toBeNull();
    expect(within(cards[1]!).getByText(/No public page until you publish it/)).toBeTruthy();
  });

  it('N-111: a published event has "Copy link", with the full address to copy by hand if that fails', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    show();
    const cards = within(screen.getByRole('list', { name: 'Events' })).getAllByRole('listitem');
    within(cards[0]!).getByRole('button', { name: /^Copy link/ }).click();
    expect(await within(cards[0]!).findByText('Link copied.')).toBeTruthy();
    expect(writeText).toHaveBeenCalledWith(window.location.origin + '/events/goal-setting-night-2027');
    writeText.mockRejectedValueOnce(new Error('denied'));
    within(cards[0]!).getByRole('button', { name: /^Copy link/ }).click();
    expect(await within(cards[0]!).findByText(/^Copy this link: .*\/events\/goal-setting-night-2027$/)).toBeTruthy();
    expect(within(cards[1]!).queryByRole('button', { name: /^Copy link/ })).toBeNull();
  });

  it('EVENTS: Close event, Publish and Unpublish call the admin action', async () => {
    const a = show();
    const cards = within(screen.getByRole('list', { name: 'Events' })).getAllByRole('listitem');
    await userEvent.click(within(cards[0]!).getByRole('button', { name: 'Close event' }));
    expect(a.set).toHaveBeenCalledWith('goal-setting-night-2027', { status: 'closed' });
    await userEvent.click(within(cards[1]!).getByRole('button', { name: 'Publish' }));
    expect(a.set).toHaveBeenCalledWith('pre-ramadan-2027', { published: true });
  });

  it('EVENTS: a new event gets its web address from the title, is checked, and saves as a draft', async () => {
    const a = show();
    await userEvent.click(screen.getByRole('button', { name: 'New event' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save as draft' }));
    expect(screen.getByText('Add a title.')).toBeTruthy();
    expect(a.save).not.toHaveBeenCalled();
    await userEvent.type(screen.getByLabelText('Title'), 'Pre-Ramadan Webinar');
    expect((screen.getByLabelText('Web address') as HTMLInputElement).value).toBe('pre-ramadan-webinar');
    await userEvent.type(screen.getByLabelText('Starts (Lagos time)'), '2027-02-06T20:00');
    await userEvent.type(screen.getByLabelText('Ends (Lagos time)'), '2027-02-06T21:00');
    await userEvent.type(screen.getByLabelText('Meeting link'), 'https://meet.example.test/pr');
    await userEvent.click(screen.getByRole('radio', { name: 'Dawn' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save as draft' }));
    expect(a.save).toHaveBeenCalledWith('pre-ramadan-webinar', expect.objectContaining({
      title: 'Pre-Ramadan Webinar', startsAt: '2027-02-06T20:00', endsAt: '2027-02-06T21:00', meetLink: 'https://meet.example.test/pr', heroImage: 'gsn-dawn',
    }));
    expect(await screen.findByRole('list', { name: 'Events' })).toBeTruthy();
  });

  it('EVENTS: editing keeps the address and shows the saved links', async () => {
    show();
    const cards = within(screen.getByRole('list', { name: 'Events' })).getAllByRole('listitem');
    await userEvent.click(within(cards[0]!).getByRole('button', { name: 'Edit' }));
    expect(screen.queryByLabelText('Web address')).toBeNull();
    expect((screen.getByLabelText('Meeting link') as HTMLInputElement).value).toBe('https://meet.example.test/sample');
    expect((screen.getByLabelText('Starts (Lagos time)') as HTMLInputElement).value).toBe('2026-12-30T20:30');
    expect((screen.getByLabelText('Scene 2 title') as HTMLInputElement).value).toBe('Look back on 2026');
  });

  it('EVENTS: registrations show the count, search narrows the list', async () => {
    show();
    const cards = within(screen.getByRole('list', { name: 'Events' })).getAllByRole('listitem');
    await userEvent.click(within(cards[0]!).getByRole('button', { name: 'Registrations' }));
    expect(screen.getByText('people have registered')).toBeTruthy();
    expect(within(screen.getByRole('list', { name: 'Registrations' })).getAllByRole('listitem')).toHaveLength(3);
    await userEvent.type(screen.getByRole('searchbox'), 'zain');
    expect(within(screen.getByRole('list', { name: 'Registrations' })).getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByText('No ticks · from the old page')).toBeTruthy();
  });

  it('EVENTS: a member sees no events and nothing is asked of the database', async () => {
    renderApp('/admin/events', { spaces: [{ ...TEST_SPACE, role: 'member' }] });
    await new Promise((done) => setTimeout(done, 100));
    expect(rpc.mock.calls.some(([name]) => name === 'admin_events')).toBe(false);
  });
});
