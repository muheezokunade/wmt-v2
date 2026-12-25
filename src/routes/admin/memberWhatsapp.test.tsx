import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as shown from '../../lib/memberWhatsapp';
import { whatsappMessage } from '../../lib/memberWhatsapp';
import { MemberWhatsapp } from './MemberWhatsapp';
import { RegistrationsPanel } from './Events';

vi.mock('../../lib/memberWhatsapp', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/memberWhatsapp')>();
  return { ...real, showMemberWhatsapp: vi.fn() };
});
afterEach(() => vi.clearAllMocks());

describe('OWNER-ONLY: one WhatsApp number at a time', () => {
  it('shows an admin one member\'s number when asked, and how many are left today', async () => {
    const user = userEvent.setup();
    vi.mocked(shown.showMemberWhatsapp).mockResolvedValue({ whatsapp: '+2340000000011', leftToday: 19 });
    render(<MemberWhatsapp spaceId="s" userId="u" name="Halimah" owner={false} />);
    expect(screen.getByText('One member at a time. The owner can see who looked.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Show WhatsApp number' }));
    expect((await screen.findByRole('link', { name: '+2340000000011' })).getAttribute('href')).toBe('https://wa.me/2340000000011');
    expect(screen.getByRole('status').textContent).toContain('The owner can see that you looked. 19 more numbers today.');
    expect(shown.showMemberWhatsapp).toHaveBeenCalledWith('s', 'u');
  });

  it('says so when the member has none, and the owner isn\'t counted', async () => {
    const user = userEvent.setup();
    vi.mocked(shown.showMemberWhatsapp).mockResolvedValue({ whatsapp: null, leftToday: null });
    render(<MemberWhatsapp spaceId="s" userId="u" name="Halimah" owner />);
    expect(screen.queryByText(/One member at a time/)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Show WhatsApp number' }));
    expect((await screen.findByRole('status')).textContent).toBe('Halimah hasn’t added a WhatsApp number.');
  });

  it('explains the daily limit', async () => {
    const user = userEvent.setup();
    vi.mocked(shown.showMemberWhatsapp).mockRejectedValue(new Error('whatsapp_limit'));
    render(<MemberWhatsapp spaceId="s" userId="u" name="Halimah" owner={false} />);
    await user.click(screen.getByRole('button', { name: 'Show WhatsApp number' }));
    expect((await screen.findByRole('alert')).textContent).toBe('You’ve seen 20 numbers in the last 24 hours. The owner can see them all.');
    expect(whatsappMessage(new Error('Failed to fetch'))).toBe('The number couldn’t be shown. Check your connection and try again.');
  });
});

describe('OWNER-ONLY: an event\'s registrations', () => {
  it('gives an admin how many registered, without the people, search or export', () => {
    render(<RegistrationsPanel title="Made-up event" data={{ event: 'e', count: 4, registrations: [] }} onExport={() => undefined} owner={false} />);
    expect(screen.getByText(/people have registered/).textContent).toBe('4 people have registered');
    expect(screen.getByText('Who registered, with their email and WhatsApp number, is for the owner.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Export CSV' })).toBeNull();
    expect(screen.queryByRole('searchbox')).toBeNull();
  });
});
