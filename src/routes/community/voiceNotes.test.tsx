import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FileError } from '../../lib/files';
import type { SpaceVoiceNote } from '../../lib/voiceNotes';
import { VoiceNotes } from './VoiceNotes';

const rpc = vi.fn();
const fileLink = vi.fn();
vi.mock('../../lib/supabase', () => ({ supabase: () => ({ rpc }) }));
vi.mock('../../lib/files', async (original) => {
  const { useQuery } = await import('@tanstack/react-query');
  return {
    ...await original<typeof import('../../lib/files')>(),
    useFileLink: (id: string | null) => useQuery({ queryKey: ['file-link', id], enabled: Boolean(id), queryFn: () => fileLink(id) as Promise<string>, retry: false }),
  };
});

const AISHA: SpaceVoiceNote = { id: 'n1', kind: 'reflection_note', seconds: 300, recorded_at: '2026-12-16T09:00:00Z', name: 'Aisha', for_name: null, mine: false };
const MINE: SpaceVoiceNote = { id: 'n2', kind: 'buddy_note', seconds: 125, recorded_at: '2026-12-15T09:00:00Z', name: 'Maryam', for_name: 'Aisha', mine: true };
const page = (notes: SpaceVoiceNote[], more = false, can_remove = false) => ({ data: { notes, more, can_remove }, error: null });
const open = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><VoiceNotes spaceId="space" /></QueryClientProvider>);

beforeEach(() => { rpc.mockReset(); fileLink.mockReset().mockResolvedValue('https://files.example.test/n'); });
afterEach(cleanup);

describe('Community → Voice notes', () => {
  it('lists each note with its name, kind, date and length', async () => {
    rpc.mockResolvedValue(page([AISHA, MINE]));
    open();
    const [first, second] = await screen.findAllByRole('listitem') as [HTMLElement, HTMLElement];
    expect(within(first).getByRole('heading', { name: 'Aisha' })).toBeTruthy();
    expect(first.textContent).toContain('Reflection · Wed 16 Dec · 5:005 minutes');
    expect(within(second).getByRole('heading', { name: 'You' })).toBeTruthy();
    expect(second.textContent).toContain('Buddy note for Aisha · Tue 15 Dec · 2:052 minutes 5 seconds');
  });

  it('asks for a recording only when someone taps Play, and says when it can’t be loaded', async () => {
    rpc.mockResolvedValue(page([AISHA]));
    const user = userEvent.setup();
    open();
    const play = await screen.findByRole('button', { name: "Play Aisha's voice note from Wed 16 Dec" });
    expect(fileLink).not.toHaveBeenCalled();
    fileLink.mockRejectedValueOnce(new FileError('network'));
    await user.click(play);
    expect((await screen.findByRole('alert')).textContent).toBe("We couldn't load this voice note. Check your connection and try again.");
    await user.click(screen.getByRole('button', { name: /^Play Aisha/ }));
    await waitFor(() => expect(document.querySelector('audio')?.getAttribute('src')).toBe('https://files.example.test/n'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('a member can delete her own note after a check, and no one else’s', async () => {
    rpc.mockResolvedValueOnce(page([AISHA, MINE])).mockResolvedValueOnce({ data: null, error: { message: 'offline' } }).mockResolvedValueOnce({ data: null, error: null }).mockResolvedValue(page([AISHA]));
    const user = userEvent.setup();
    open();
    await screen.findByRole('heading', { name: 'Aisha' });
    expect(screen.queryByRole('button', { name: /^Remove/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Delete your voice note from Tue 15 Dec' }));
    const sheet = screen.getByRole('dialog', { name: 'Delete your voice note?' });
    expect(rpc).toHaveBeenCalledTimes(1);
    await user.click(within(sheet).getByRole('button', { name: 'Delete' }));
    expect((await within(sheet).findByRole('alert')).textContent).toContain("That didn't work");
    await user.click(within(sheet).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Your voice note was deleted.')).toBeTruthy();
    expect(rpc).toHaveBeenCalledWith('delete_voice_note', { p_file: 'n2' });
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'You' })).toBeNull());
    expect(screen.queryByRole('dialog')).toBeNull();
    // Its Delete button went with it: the keyboard carries on from the notice, not the top of the page.
    expect(document.activeElement?.textContent).toBe('Your voice note was deleted.');
  });

  it('starting one note pauses the one before', async () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) { this.dispatchEvent(new Event('play')); return Promise.resolve(); });
    const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (this: HTMLMediaElement) { this.dispatchEvent(new Event('pause')); });
    rpc.mockResolvedValue(page([AISHA, MINE]));
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByRole('button', { name: /^Play Aisha/ }));
    expect(await screen.findByRole('button', { name: /^Pause Aisha/ })).toBeTruthy();
    expect(pause).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: /^Play your/ }));
    expect(await screen.findByRole('button', { name: /^Pause your/ })).toBeTruthy();
    expect(await screen.findByRole('button', { name: /^Play Aisha/ })).toBeTruthy();
    expect(pause).toHaveBeenCalledTimes(1);
    play.mockRestore();
    pause.mockRestore();
  });

  it('an admin can remove anyone’s', async () => {
    rpc.mockResolvedValueOnce(page([AISHA], false, true)).mockResolvedValueOnce({ data: null, error: null }).mockResolvedValue(page([], false, true));
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByRole('button', { name: /^Remove Aisha/ }));
    await user.click(within(screen.getByRole('dialog', { name: "Remove Aisha's voice note?" })).getByRole('button', { name: 'Remove' }));
    expect(await screen.findByText('The voice note was removed.')).toBeTruthy();
    expect(await screen.findByText(/No voice notes yet/)).toBeTruthy();
  });

  it('asks for the next page from the last note', async () => {
    rpc.mockResolvedValueOnce(page([AISHA], true)).mockResolvedValueOnce(page([MINE]));
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByRole('button', { name: 'Show more' }));
    expect(await screen.findByRole('heading', { name: 'You' })).toBeTruthy();
    expect(rpc).toHaveBeenLastCalledWith('space_voice_notes', { p_space: 'space', p_before: AISHA.recorded_at, p_before_id: 'n1' });
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
  });

  it('offers another try when the list can’t be loaded', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'offline' } }).mockResolvedValue(page([AISHA]));
    const user = userEvent.setup();
    open();
    await user.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'Aisha' })).toBeTruthy();
  });
});
