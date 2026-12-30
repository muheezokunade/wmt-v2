// SECOND-CLOSE (#1064): Close your day opened again the same day shows what was written, and a second close empties nothing.
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SavedEntry } from '../../lib/closeForm';
import * as files from '../../lib/files';
import * as journal from '../../lib/journal';
import { myDayKey, type MyDay } from '../../lib/today';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

const read = vi.hoisted(() => vi.fn<() => Promise<{ data: unknown; error: unknown }>>());
// Only the saved entry is read here; everything else is as in the other tests, with no server.
vi.mock('../../lib/supabase', async (o) => {
  const real = await o<typeof import('../../lib/supabase')>();
  const query: unknown = new Proxy({}, { get: (_t, key) => (key === 'maybeSingle' ? read : () => query) });
  return { ...real, supabase: () => ({ from: (table: string) => (table === 'journal_entries' ? query : real.supabase().from(table)), rpc: () => real.supabase().rpc('none') }) };
});
vi.mock('../../lib/files', async (o) => ({ ...(await o<typeof import('../../lib/files')>()), uploadFile: vi.fn() }));
vi.mock('../../lib/journal', async (o) => ({ ...(await o<typeof import('../../lib/journal')>()), flushEntries: vi.fn() }));
const recorder = vi.hoisted(() => ({ note: null as null | { blob: Blob; seconds: number } }));
vi.mock('../../components/VoiceRecorder', async () => {
  const { useEffect } = await import('react');
  return { VoiceRecorder: ({ onState }: { onState: (s: unknown) => void }) => {
    useEffect(() => { if (recorder.note) onState({ recording: false, unsent: recorder.note, inHand: true }); }, [onState]);
    return <p>Recorder</p>;
  } };
});

const D = '2027-03-10';
const DAY = {
  day: D, now: `${D}T20:40:00Z`, lock_at: `${D}T22:00:00Z`, time_zone: 'Africa/Lagos', standard_pct: 80, tasks: [], result: null, yesterday: null,
  stats: { coins: 0, xp: 0, streak: 0, best_streak: 0 }, week: { on_track: 0, closed: 0 }, has_goals: true, plan_month: null,
  family: { id: 'f', name: 'Ihsan', members: [{ user_id: TEST_USER.id, first_name: 'Amina', me: true, buddy: false, pct: 0 }] },
} as unknown as MyDay;
const SAVED: SavedEntry = { client_id: 's1', mood: 4, gratitude: 'Rain', reflection: 'Private words', voice_file_id: null, prompt: 'Where did my time go today?', share_with: ['family'] };

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  recorder.note = null;
  read.mockResolvedValue({ data: SAVED, error: null });
  vi.mocked(journal.flushEntries).mockResolvedValue({ sent: 1, streak: 1, offline: false, refused: 0 });
});
function open() {
  const view = renderApp('/today/close');
  view.queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), DAY);
  return view;
}
const box = (name: string) => screen.getByLabelText<HTMLTextAreaElement>(name);
const thanks = 'One thing you are grateful for';
const words = 'Your reflection';
const filled = () => waitFor(() => expect(box(thanks).value).toBe('Rain'));
const close = (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: 'Close my day' }));
const sent = () => journal.pendingEntries(TEST_USER.id)[0];

describe('a second close, with a connection', () => {
  it('shows every answer, its question and who sees it; closing says only what changed', async () => {
    const user = userEvent.setup();
    open();
    await screen.findByLabelText(thanks);
    await filled();
    expect(box(words).value).toBe('Private words');
    expect(screen.getByRole('radio', { name: 'Good' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('switch', { name: /My family/ }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByText('Where did my time go today?')).toBeTruthy();
    expect(journal.loadDraft(TEST_USER.id, D)).toBeNull(); // looking isn't typing
    await user.type(box(thanks), ' and sleep');
    await close(user);
    await screen.findByText(/^Jazaakumullahu khayran/);
    expect(sent()).toMatchObject({ mood: 4, gratitude: 'Rain and sleep', reflection: 'Private words', share_with: ['family'], prompt: SAVED.prompt, changed: ['gratitude'], seen: ['s1'] });
    expect(journal.loadDraft(TEST_USER.id, D)).toBeNull();
  });

  it('an answer can be cleared on purpose, and shared with fewer', async () => {
    const user = userEvent.setup();
    open();
    await screen.findByLabelText(thanks);
    await filled();
    await user.clear(box(words));
    await user.click(screen.getByRole('switch', { name: /My family/ }));
    await close(user);
    await screen.findByText(/^Jazaakumullahu khayran/);
    expect(sent()).toMatchObject({ reflection: '', share_with: [], changed: ['reflection', 'share_with'], seen: ['s1'] });
  });

  it('a slow read never goes over what they are typing', async () => {
    const user = userEvent.setup();
    let answer: (v: { data: unknown; error: unknown }) => void = () => undefined;
    read.mockReturnValue(new Promise((done) => { answer = done; }));
    open();
    await user.type(await screen.findByLabelText(thanks), 'Sleep');
    await act(async () => { answer({ data: SAVED, error: null }); });
    await waitFor(() => expect(box(words).value).toBe('Private words'));
    expect(box(thanks).value).toBe('Sleep');
  });

  it('nothing saved yet: the form is blank, as on a first close', async () => {
    read.mockResolvedValue({ data: null, error: null });
    open();
    await screen.findByLabelText(thanks);
    await waitFor(() => expect(read).toHaveBeenCalled());
    expect(box(thanks).value).toBe('');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Close my day' }).disabled).toBe(true);
  });
});

describe('with no connection, or a read that fails', () => {
  it('the form opens blank, and the entry says it hadn’t seen the saved one, so the database keeps the rest', async () => {
    const user = userEvent.setup();
    read.mockResolvedValue({ data: null, error: { message: 'offline' } });
    vi.mocked(journal.flushEntries).mockResolvedValue({ sent: 0, streak: null, offline: true, refused: 0 });
    open();
    await user.click(await screen.findByRole('radio', { name: 'Hard' }));
    await waitFor(() => expect(read).toHaveBeenCalled());
    expect(box(thanks).value).toBe('');
    await close(user);
    await screen.findByText(/^Saved on this phone/);
    expect(sent()).toMatchObject({ mood: 1, gratitude: '', reflection: '', changed: ['mood'], seen: [] });
  });

  it('opens with the entry waiting on the phone, so a second, shorter close keeps the first', async () => {
    const user = userEvent.setup();
    read.mockResolvedValue({ data: null, error: { message: 'offline' } });
    vi.mocked(journal.flushEntries).mockResolvedValue({ sent: 0, streak: null, offline: true, refused: 0 });
    const first = open();
    await user.type(await screen.findByLabelText(thanks), 'Bread');
    await user.type(box(words), 'Long words');
    await close(user);
    await screen.findByText(/^Saved on this phone/);
    first.unmount();
    open();
    await screen.findByLabelText(thanks);
    await waitFor(() => expect(box(words).value).toBe('Long words'));
    await user.click(screen.getByRole('radio', { name: 'Okay' }));
    await close(user);
    await screen.findByText(/^Saved on this phone/);
    expect(journal.pendingEntries(TEST_USER.id)).toHaveLength(1);
    expect(sent()).toMatchObject({ mood: 3, gratitude: 'Bread', reflection: 'Long words', changed: ['gratitude', 'reflection', 'mood'] });
  });
});

describe('voice notes', () => {
  const VOICE = { ...SAVED, reflection: null, voice_file_id: 'v1' };

  it('an entry that is a voice note opens on it, says so, and leaving asks nothing', async () => {
    read.mockResolvedValue({ data: VOICE, error: null });
    const { router } = open();
    expect(await screen.findByText('Voice reflection saved. It goes with your entry.')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Record it' }).getAttribute('aria-checked')).toBe('true');
    await act(async () => { await router.navigate('/you'); });
    await waitFor(() => expect(router.state.location.pathname).toBe('/you'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closed again with no new note, the saved one isn’t called changed', async () => {
    const user = userEvent.setup();
    read.mockResolvedValue({ data: VOICE, error: null });
    open();
    await screen.findByText('Voice reflection saved. It goes with your entry.');
    await user.click(screen.getByRole('radio', { name: 'Great' }));
    await close(user);
    await screen.findByText(/^Jazaakumullahu khayran/);
    expect(sent()).toMatchObject({ voice_file_id: 'v1', changed: ['mood'] });
  });

  it('a new note replaces the saved one', async () => {
    const user = userEvent.setup();
    read.mockResolvedValue({ data: VOICE, error: null });
    vi.mocked(files.uploadFile).mockResolvedValue({ id: 'v2' } as files.StoredFile);
    recorder.note = { blob: new Blob(['x']), seconds: 9 };
    open();
    await screen.findByText('Recorder');
    await filled();
    expect(screen.queryByText('Voice reflection saved. It goes with your entry.')).toBeNull(); // the new one is in hand
    await close(user);
    await screen.findByText(/^Jazaakumullahu khayran/);
    expect(sent()).toMatchObject({ voice_file_id: 'v2', changed: ['voice_file_id'], seen: ['s1'] });
  });
});
