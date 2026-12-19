// GSN-2027: Admin › Events: count, list, search and CSV for owners and admins; members see nothing.
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TEST_SPACE, renderApp } from '../../test/renderApp';
import { EventsScreen } from './Events';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('../../lib/supabase', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/supabase')>();
  return { ...real, supabase: () => ({ rpc, from: () => ({ select: () => ({ order: () => Promise.resolve({ data: [], error: null }) }) }) }) };
});
afterEach(() => rpc.mockReset());

const data = {
  event: 'gsn-2027', count: 2,
  registrations: [
    { first_name: 'Aisha', last_name: 'Bello', email: 'aisha@example.test', whatsapp: '+2348100000000', gender: 'sister' as const,
      pillars: ['faith' as const], reminder_ok: true, contact_ok: false, source: 'web' as const, created_at: '2026-12-20T10:00:00Z' },
    { first_name: 'Musa', last_name: 'Ade', email: 'musa@example.test', whatsapp: '+447700900123', gender: 'brother' as const,
      pillars: ['health' as const, 'work' as const], reminder_ok: false, contact_ok: true, source: 'import' as const, created_at: '2026-12-01T10:00:00Z' },
  ],
};

describe('GSN-2027: Admin › Events', () => {
  it('GSN-2027: shows the count and everyone, and search narrows the list', async () => {
    render(<EventsScreen data={data} onExport={() => {}} />);
    expect(screen.getByText('people have registered')).toBeTruthy();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByText('Brother · Health, Work · 1 Dec, 11:00 · from the old page')).toBeTruthy();
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search' }), 'aisha');
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    await userEvent.clear(screen.getByRole('searchbox', { name: 'Search' }));
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search' }), 'nobody');
    expect(screen.getByText('No one matches “nobody”.')).toBeTruthy();
  });

  it('GSN-2027: Export CSV calls the export', async () => {
    const onExport = vi.fn();
    render(<EventsScreen data={data} onExport={onExport} />);
    await userEvent.click(screen.getByRole('button', { name: 'Export CSV' }));
    expect(onExport).toHaveBeenCalledOnce();
  });

  it('GSN-2027: a member sees no list, and nothing is asked of the database', async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    renderApp('/admin/events', { spaces: [{ ...TEST_SPACE, role: 'member' }] });
    expect(await screen.findByText('Only the Space’s owner and admins see this.')).toBeTruthy();
    expect(rpc.mock.calls.filter(([n]) => n === 'admin_event_registrations')).toHaveLength(0);
  });

  it('GSN-2027: You shows the Events row to admins only', async () => {
    rpc.mockImplementation((name: string) => Promise.resolve({
      data: name === 'my_day' ? { stats: { xp: 0, coins: 0, streak: 0, best_streak: 0 }, week: { on_track: 0, closed: 0 }, tasks: [] } : null, error: null }));
    renderApp('/you', { spaces: [{ ...TEST_SPACE, role: 'member' }] });
    await screen.findByRole('link', { name: /^Medals and certificates/ });
    expect(screen.queryByRole('link', { name: /^Events/ })).toBeNull();
  });
});
