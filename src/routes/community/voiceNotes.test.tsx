import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FileError } from '../../lib/files';
import type { SpaceVoiceNote } from '../../lib/voiceNotes';
import { VoiceNotes } from './VoiceNotes';

const rpc = vi.fn();
const fileLink = vi.fn();
const TEST_USER_ID = vi.hoisted(() => 'me-1');
vi.mock('../../lib/auth', async (original) => ({ ...await original<typeof import('../../lib/auth')>(), useAuth: () => ({ user: { id: TEST_USER_ID } }) }));
// STAR-NOTE: her own starred notes are read, and starred, on the files table itself.
const files = vi.hoisted(() => ({ starred: [] as string[], updates: [] as Array<{ id: string; starred: boolean; owner: string }>, fail: false }));
vi.mock('../../lib/supabase', () => ({
  supabase: () => ({
    rpc,
    from: () => ({
      select: () => {
        const q = { eq: () => q, then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: files.starred.map((id) => ({ id })), error: null }).then(ok) };
        return q;
      },
      update: ({ starred }: { starred: boolean }) => {
        const where: Record<string, string> = {};
        const q = {
          eq: (col: string, v: string) => { where[col] = v; return q; },
          select: () => {
            if (files.fail) return Promise.resolve({ data: null, error: { message: 'offline' } });
            files.updates.push({ id: where.id!, starred, owner: where.owner_id! });
            return Promise.resolve({ data: [{ id: where.id }], error: null });
          },
        };
        return q;
      },
    }),
  }),
}));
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

beforeEach(() => { files.starred = []; files.updates = []; files.fail = false; rpc.mockReset(); fileLink.mockReset().mockResolvedValue('https://files.example.test/n'); });
afterEach(cleanup);

describe('Community → Voice notes', () => {
  it('lists each note with its name, kind, date and length', async () => {
    rpc.mockResolvedValue(page([AISHA, MINE]));
    open();
    const [first, second] = await screen.findAllByRole('listitem') as [HTMLElement, HTMLElement];
    // N-45
    expect(screen.getByText(/Every member can listen\./)).toBeTruthy();
    expect(screen.queryByText(/Reflections and buddy notes/)).toBeNull();
    expect(within(first).getByRole('heading', { name: 'Aisha' })).toBeTruthy();
    expect(first.textContent).toContain('Reflection · Wed 16 Dec · 5 minutes');
    expect(within(second).getByRole('heading', { name: 'You' })).toBeTruthy();
    expect(second.textContent).toContain('Note to Aisha · Tue 15 Dec · 2 minutes 5 seconds');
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
    expect(screen.queryByRole('button', { name: /^Delete/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'More options for your voice note from Tue 15 Dec' }));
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

  it('COMMUNITY-LOOK: shows only the reflections, the buddy notes or her own', async () => {
    rpc.mockResolvedValue(page([AISHA, MINE]));
    open();
    await screen.findByRole('heading', { name: 'Aisha' });
    const names = () => screen.queryAllByRole('listitem').map((li) => within(li).getByRole('heading').textContent);
    for (const [chip, who] of [['Reflections', ['Aisha']], ['Buddy notes', ['You']], ['Yours', ['You']], ['All', ['Aisha', 'You']]] as const) {
      await userEvent.click(screen.getByRole('button', { name: chip }));
      expect(names()).toEqual(who);
    }
  });

  it('COMMUNITY-LOOK: a filter with nothing yet still offers to look further back', async () => {
    rpc.mockResolvedValue(page([AISHA], true));
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Yours' }));
    expect(screen.getByText(/None in the newest voice notes/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Show more' })).toBeTruthy();
  });

  it('COMMUNITY-LOOK: a note plays at 1×, 1.5× and 2×', async () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
    rpc.mockResolvedValue(page([AISHA]));
    open();
    await userEvent.click(await screen.findByRole('button', { name: /^Play Aisha/ }));
    for (const [now, next] of [[1, 1.5], [1.5, 2], [2, 1]]) {
      await userEvent.click(await screen.findByRole('button', { name: new RegExp(`^Speed ${now}×`) }));
      expect(document.querySelector('audio')!.playbackRate).toBe(next);
    }
    play.mockRestore();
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

describe('STAR-NOTE: star your own voice notes to keep them', () => {
  it('offers the star on her own notes only, and says a starred one is kept', async () => {
    files.starred = ['n2'];
    rpc.mockResolvedValue(page([AISHA, MINE]));
    open();
    const [first, second] = await screen.findAllByRole('listitem') as [HTMLElement, HTMLElement];
    expect(within(first).queryByRole('button', { name: /^Star/ })).toBeNull();
    await userEvent.click(within(second).getByRole('button', { name: /^More options/ }));
    const starButton = await within(second).findByRole('button', { name: /^Star(red)? your voice note/ });
    expect(starButton.getAttribute('aria-pressed')).toBe('true');
    // UX pass: the word says it too, not only the colour.
    expect(starButton.textContent?.trim()).toMatch(/^Starred your voice note/);
    expect(second.textContent).toContain('Kept after 90 days, until you unstar or delete it.');
    expect(screen.getByText(/Star your own to keep them\./)).toBeTruthy();
  });

  it('stars and unstars her own note, as herself', async () => {
    const user = userEvent.setup();
    rpc.mockResolvedValue(page([MINE]));
    open();
    await user.click(await screen.findByRole('button', { name: /^More options/ }));
    const button = await screen.findByRole('button', { name: /^Star(red)? your voice note/ });
    expect(button.getAttribute('aria-pressed')).toBe('false');
    await user.click(button);
    await waitFor(() => expect(button.getAttribute('aria-pressed')).toBe('true'));
    expect(button.textContent?.trim()).toMatch(/^Starred your voice note/);
    expect(screen.getByText('Kept after 90 days, until you unstar or delete it.')).toBeTruthy();
    await user.click(button);
    await waitFor(() => expect(button.getAttribute('aria-pressed')).toBe('false'));
    expect(files.updates.map((u) => [u.id, u.starred])).toEqual([['n2', true], ['n2', false]]);
    expect(files.updates.every((u) => u.owner === TEST_USER_ID)).toBe(true);
  });

  it('says so when the star doesn’t save, and leaves it as it was', async () => {
    const user = userEvent.setup();
    files.fail = true;
    rpc.mockResolvedValue(page([MINE]));
    open();
    await user.click(await screen.findByRole('button', { name: /^More options/ }));
    const button = await screen.findByRole('button', { name: /^Star(red)? your voice note/ });
    await user.click(button);
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(button.getAttribute('aria-pressed')).toBe('false');
  });
});
