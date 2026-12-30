import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as files from '../../lib/files';
import * as journal from '../../lib/journal';
import { forgetNote } from '../../lib/keptNote';
import { myDayKey, type MyDay } from '../../lib/today';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

// Bug 4 (6 Dec): a note recorded but not sent with the recorder's own Send was dropped by Close my day.
const state = vi.hoisted(() => ({ value: { recording: false, unsent: null as null | { blob: Blob; seconds: number } } }));
vi.mock('../../components/VoiceRecorder', () => ({
  VoiceRecorder: ({ onState, onSend, sendError, maxSeconds }: { onSend?: (note: { blob: Blob; seconds: number; type: string }) => Promise<void>; onState?: (s: typeof state.value) => void; sendError?: string | null; maxSeconds?: number }) => {
    useEffect(() => { onState?.(state.value); }, [onState]);
    // Like the real recorder: its error shows only with a recorded note.
    return <div data-max={maxSeconds}><button type="button" onClick={() => void onSend?.({ blob: new Blob(['x']), seconds: 240, type: 'audio/webm' }).catch(() => undefined)}>Send</button>{sendError && state.value.unsent && <p role="alert">{sendError}</p>}</div>;
  },
}));
vi.mock('../../lib/files', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../lib/files')>()), uploadFile: vi.fn() }));
vi.mock('../../lib/journal', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../lib/journal')>()), flushEntries: vi.fn() }));
const kept = vi.hoisted(() => ({ note: null as unknown }));
vi.mock('../../lib/keptNote', () => ({ keptNote: vi.fn(async () => kept.note), forgetNote: vi.fn(async () => undefined), forgetOldNotes: vi.fn(async () => undefined) }));
beforeEach(() => { window.localStorage.clear(); kept.note = null; });
afterEach(() => vi.clearAllMocks());

const DAY = {
  day: '2027-03-10', now: '2027-03-10T20:40:00Z', lock_at: '2027-03-10T22:00:00Z', time_zone: 'Africa/Lagos', standard_pct: 80,
  tasks: [], result: null, yesterday: null, stats: { coins: 0, xp: 0, streak: 0, best_streak: 0 }, week: { on_track: 0, closed: 0 },
  family: null, has_goals: true, plan_month: null,
} as unknown as MyDay;

function open() {
  const view = renderApp('/today/close');
  view.queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), DAY);
  view.queryClient.setQueryData(['tomorrow-actions', TEST_SPACE.id], []);
  view.queryClient.setQueryData(['has-mentor', TEST_SPACE.id, TEST_USER.id], false);
  view.queryClient.setQueryData(['gratitude-streak', TEST_SPACE.id, TEST_USER.id], 1);
  view.queryClient.setQueryData(journal.pastEntriesKey(TEST_SPACE.id, TEST_USER.id, '2027-03-01'), []);
  return view;
}

it('Close my day sends a recorded note that was not sent yet, and attaches it', async () => {
  const user = userEvent.setup();
  state.value = { recording: false, unsent: { blob: new Blob(['x'], { type: 'audio/webm' }), seconds: 12 } };
  vi.mocked(files.uploadFile).mockResolvedValue({ id: 'voice-1', kind: 'journal_note', mime: 'audio/webm', size_bytes: 1, duration_seconds: 12, created_at: '' });
  vi.mocked(journal.flushEntries).mockResolvedValue({ sent: 1, streak: 1, offline: false, refused: 0 });
  open();
  await user.click(await screen.findByRole('radio', { name: /Speak it|Record/ }));
  await user.click(screen.getByRole('button', { name: 'Close my day' }));
  expect(files.uploadFile).toHaveBeenCalledWith(expect.objectContaining({ kind: 'journal_note', seconds: 12 }));
  expect(await screen.findByText('Jazaakumullahu khayran for showing up today.')).toBeTruthy();
  expect(journal.pendingEntries(TEST_USER.id)[0]?.voice_file_id).toBe('voice-1');
});

it('if that upload fails, the day is not closed and the screen says why', async () => {
  const user = userEvent.setup();
  state.value = { recording: false, unsent: { blob: new Blob(['x'], { type: 'audio/webm' }), seconds: 12 } };
  vi.mocked(files.uploadFile).mockRejectedValue(new files.FileError('network'));
  open();
  await user.click(await screen.findByRole('radio', { name: /Speak it|Record/ }));
  await user.click(screen.getByRole('button', { name: 'Close my day' }));
  expect((await screen.findByRole('alert')).textContent).toMatch(/couldn't upload your voice note, so your day isn't closed yet/);
  expect(journal.flushEntries).not.toHaveBeenCalled();
});

it('while still recording, it asks to stop first', async () => {
  const user = userEvent.setup();
  state.value = { recording: true, unsent: null };
  open();
  await user.click(await screen.findByRole('radio', { name: /Speak it|Record/ }));
  await user.click(screen.getByRole('button', { name: 'Close my day' }));
  expect((await screen.findByRole('alert')).textContent).toBe('Stop your recording first, then close your day.');
});

// Muheez, 30 Dec: "Can the VN be 5 minutes too?"
it('a voice reflection can be 5 minutes', async () => {
  const user = userEvent.setup();
  state.value = { recording: false, unsent: null };
  open();
  await user.click(await screen.findByRole('radio', { name: 'Record it' }));
  expect(document.querySelector('[data-max]')?.getAttribute('data-max')).toBe('300');
});

// Claude 8, 30 Dec: closing while the note was still going up saved the day without it, and said thank you.
it('Close my day waits for a note that is still being sent, and it goes once', async () => {
  const user = userEvent.setup();
  state.value = { recording: false, unsent: null };
  let arrive: (file: files.StoredFile) => void = () => {};
  vi.mocked(files.uploadFile).mockImplementation(() => new Promise((done) => { arrive = done; }));
  vi.mocked(journal.flushEntries).mockResolvedValue({ sent: 1, streak: 1, offline: false, refused: 0 });
  open();
  await user.click(await screen.findByRole('radio', { name: 'Record it' }));
  await user.click(screen.getByRole('button', { name: 'Send' }));
  await user.click(screen.getByRole('button', { name: 'Close my day' }));
  expect(journal.flushEntries).not.toHaveBeenCalled();
  expect(journal.pendingEntries(TEST_USER.id)).toHaveLength(0);
  arrive({ id: 'voice-9', kind: 'journal_note', mime: 'audio/webm', size_bytes: 1, duration_seconds: 240, created_at: '' });
  expect(await screen.findByText('Jazaakumullahu khayran for showing up today.')).toBeTruthy();
  expect(files.uploadFile).toHaveBeenCalledTimes(1);
  expect(journal.pendingEntries(TEST_USER.id)[0]?.voice_file_id).toBe('voice-9');
  expect(forgetNote).toHaveBeenCalledWith(`${TEST_USER.id} journal 2027-03-10`);
});

it('if a note on its way fails, the day stays open and the note stays on the phone', async () => {
  const user = userEvent.setup();
  state.value = { recording: false, unsent: null };
  let lose: (why: Error) => void = () => {};
  vi.mocked(files.uploadFile).mockImplementation(() => new Promise((_done, fail) => { lose = fail; }));
  open();
  await user.click(await screen.findByRole('radio', { name: 'Record it' }));
  await user.click(screen.getByRole('button', { name: 'Send' }));
  await user.click(screen.getByRole('button', { name: 'Close my day' }));
  lose(new files.FileError('network'));
  expect((await screen.findByRole('alert')).textContent).toMatch(/your day isn't closed yet/);
  expect(journal.flushEntries).not.toHaveBeenCalled();
  expect(forgetNote).not.toHaveBeenCalled();
});

it('opens on Record it when a note from earlier today is still on the phone', async () => {
  kept.note = { parts: [new Uint8Array([1])], type: 'audio/webm', seconds: 200 };
  state.value = { recording: false, unsent: null };
  open();
  expect((await screen.findByRole('radio', { name: 'Record it' })).getAttribute('aria-checked') ?? String((screen.getByRole('radio', { name: 'Record it' }) as HTMLInputElement).checked)).toBe('true');
});
