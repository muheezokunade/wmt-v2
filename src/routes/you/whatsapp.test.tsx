import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Whatsapp } from '../../lib/whatsapp';

let state: Whatsapp = { open: true, phone: null, status: 'off' };
const rpc = vi.fn<(name: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { code?: string; message: string } | null }>>(async (name) => ({ data: name === 'my_whatsapp' ? state : null, error: null }));
vi.mock('../../lib/supabase', () => ({ supabase: () => ({ rpc }), isSupabaseConfigured: true }));
const { WhatsappReminders } = await import('./WhatsappReminders');

const show = (next: Whatsapp) => {
  state = next;
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><WhatsappReminders userId="u1" /></QueryClientProvider>);
};
afterEach(() => { cleanup(); rpc.mockClear(); });

describe('MT-07: WhatsApp reminders in Settings', () => {
  it('shows nothing while it’s switched off', async () => {
    const { container } = show({ open: false, phone: null, status: 'off' });
    await vi.waitFor(() => expect(rpc).toHaveBeenCalledWith('my_whatsapp'));
    expect(container.textContent).toBe('');
  });

  it('sends a code only after she agrees, then asks for it', async () => {
    show({ open: true, phone: null, status: 'off' });
    await userEvent.type(await screen.findByLabelText('WhatsApp number'), '0803 123 4567');
    const send = screen.getByRole('button', { name: 'Send me a code' });
    expect(send).toHaveProperty('disabled', true);
    await userEvent.click(screen.getByRole('checkbox'));
    state = { open: true, phone: '+2348031234567', status: 'waiting' };
    await userEvent.click(send);
    expect(rpc).toHaveBeenCalledWith('whatsapp_start', { p_phone: '0803 123 4567', p_agree: true });
    expect(await screen.findByText(/We sent a 6-digit code to \+2348031234567/)).toBeTruthy();
  });

  it('says when a code is wrong, and keeps the step open', async () => {
    show({ open: true, phone: '+2348031234567', status: 'waiting' });
    await userEvent.type(await screen.findByLabelText('Code'), '123456');
    rpc.mockResolvedValueOnce({ data: false, error: null });
    await userEvent.click(screen.getByRole('button', { name: 'Turn on' }));
    expect((await screen.findByRole('alert')).textContent).toContain("isn't right");
    expect(screen.getByLabelText('Code')).toHaveProperty('value', '');
  });

  it('can always be turned off, even after the switch is off again, and hides most of the number', async () => {
    show({ open: false, phone: '+2348031234567', status: 'on' });
    expect((await screen.findByText(/^On, for/)).textContent).toContain('+234 ••• ••• 4567');
    await userEvent.click(screen.getByRole('button', { name: 'Turn off' }));
    expect(rpc).toHaveBeenCalledWith('whatsapp_turn_off', undefined);
  });

  it('explains a number it can’t use, and too many codes', async () => {
    show({ open: true, phone: null, status: 'off' });
    await userEvent.type(await screen.findByLabelText('WhatsApp number'), '12345678');
    await userEvent.click(screen.getByRole('checkbox'));
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'bad_phone' } });
    await userEvent.click(screen.getByRole('button', { name: 'Send me a code' }));
    expect((await screen.findByRole('alert')).textContent).toContain('country code');
    rpc.mockResolvedValueOnce({ data: null, error: { code: 'PT429', message: 'x' } });
    await userEvent.click(screen.getByRole('button', { name: 'Send me a code' }));
    await vi.waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Too many codes'));
  });
});
