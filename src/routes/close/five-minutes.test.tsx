// FIVE-MINUTES (Muheez, 30 Dec): voice notes up to 5 minutes in Close your day and the family chat, with the real recorder
// and a stand-in microphone. One upload and one post for each note, and none is lost, or sent, without the member saying so.
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { AuthContext } from '../../lib/auth';
import * as familySpace from '../../lib/familySpace';
import * as files from '../../lib/files';
import * as journal from '../../lib/journal';
import { myDayKey, type MyDay } from '../../lib/today';
import { TEST_SPACE, TEST_USER, renderApp } from '../../test/renderApp';

const flash = vi.hoisted(() => vi.fn());
vi.mock('../../lib/motion', async (o) => ({ ...(await o<typeof import('../../lib/motion')>()), useTick: () => ({ done: false, flash }) }));
vi.mock('../../lib/files', async (o) => ({ ...(await o<typeof import('../../lib/files')>()), uploadFile: vi.fn() }));
vi.mock('../../lib/journal', async (o) => ({ ...(await o<typeof import('../../lib/journal')>()), flushEntries: vi.fn() }));
vi.mock('../../lib/familySpace', async (o) => ({ ...(await o<typeof import('../../lib/familySpace')>()), postFamilyVoice: vi.fn() }));
vi.mock('../../lib/opus/encoder', async (o) => ({
  ...(await o<object>()),
  canEncodeOpus: () => true,
  OpusEncoder: class {
    async whenReady() {}
    encode() {}
    cancel() {}
    async finish() { return { blob: new Blob(['sound'], { type: 'audio/webm' }) }; }
  },
}));

let mic: { onaudioprocess: ((e: unknown) => void) | null };
const track = { stop() {}, addEventListener() {}, readyState: 'live', muted: false };
class FakeContext {
  state = 'running'; sampleRate = 48_000; destination = {};
  async resume() {}
  async close() {}
  createMediaStreamSource() { return { connect() {} }; }
  createAnalyser() { return { fftSize: 512, getByteTimeDomainData() {} }; }
  createScriptProcessor() { mic = { onaudioprocess: null, connect() {}, disconnect() {} } as never; return mic; }
}
let uploads: { land: (id: string) => Promise<void>; fail: () => Promise<void> }[];
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });
beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  vi.stubGlobal('AudioContext', FakeContext);
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: async () => ({ getTracks: () => [track], getAudioTracks: () => [track] }) } });
  URL.createObjectURL = () => 'blob:note';
  URL.revokeObjectURL = () => undefined;
  uploads = [];
  vi.mocked(files.uploadFile).mockImplementation(() => new Promise((done, fail) => {
    uploads.push({
      land: async (id) => { done({ id } as files.StoredFile); await settle(); },
      fail: async () => { fail(new files.FileError('network')); await settle(); },
    });
  }));
  vi.mocked(journal.flushEntries).mockResolvedValue({ sent: 1, streak: 1, offline: false, refused: 0 });
  vi.mocked(familySpace.postFamilyVoice).mockResolvedValue(undefined);
});

// The page can change underneath a screen that crashed on the way out, so every test looks for that too.
let logged: MockInstance;
beforeEach(() => { logged = vi.spyOn(console, 'error'); });
afterEach(() => {
  const crashes = logged.mock.calls.map((c) => c.map(String).join(' ')).filter((line) => /crashed|caught the following error|Uncaught|Invalid blocker/.test(line));
  logged.mockRestore();
  expect(crashes).toEqual([]);
});

const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>('button', { name });
type User = ReturnType<typeof userEvent.setup>;
/** The stand-in microphone hears this many seconds. */
const speak = (seconds: number) => act(async () => {
  mic.onaudioprocess?.({ inputBuffer: { getChannelData: () => new Float32Array(48_000 * seconds) } });
  await new Promise((r) => setTimeout(r, 150));
});
async function record(user: User, seconds = 4) {
  await user.click(button('Start recording'));
  await screen.findByRole('button', { name: 'Stop recording' });
  await speak(seconds);
  await user.click(button('Stop recording'));
  await screen.findByRole('button', { name: 'Play your note' });
}

const DAY = {
  day: '2027-03-10', now: '2027-03-10T20:40:00Z', lock_at: '2027-03-10T22:00:00Z', time_zone: 'Africa/Lagos', standard_pct: 80,
  tasks: [], result: null, yesterday: null, stats: { coins: 0, xp: 0, streak: 0, best_streak: 0 }, week: { on_track: 0, closed: 0 },
  family: null, has_goals: true, plan_month: null,
} as unknown as MyDay;
const saved = () => journal.pendingEntries(TEST_USER.id).map((e) => [e.voice_file_id, e.reflection]);

async function openClose(user: User, mode: 'Record it' | 'Write it' = 'Record it') {
  const view = renderApp('/today/close');
  view.queryClient.setQueryData(myDayKey(TEST_SPACE.id, TEST_USER.id), DAY);
  view.queryClient.setQueryData(['tomorrow-actions', TEST_SPACE.id], []);
  view.queryClient.setQueryData(['has-mentor', TEST_SPACE.id, TEST_USER.id], false);
  view.queryClient.setQueryData(['gratitude-streak', TEST_SPACE.id, TEST_USER.id], 1);
  view.queryClient.setQueryData(journal.pastEntriesKey(TEST_SPACE.id, TEST_USER.id, '2027-03-01'), []);
  await user.click(await screen.findByRole('radio', { name: mode }));
  return view;
}

describe('Close your day', () => {
  it('a note can be 5 minutes, and Write it and back keeps it: recording pauses while it is out of sight', async () => {
    const user = userEvent.setup();
    await openClose(user);
    expect(screen.getByText('Up to 5:00')).toBeTruthy();
    await user.click(button('Start recording'));
    await screen.findByRole('button', { name: 'Stop recording' });
    await speak(200);
    await user.click(screen.getByRole('radio', { name: 'Write it' }));
    await speak(50); // not heard
    await user.click(screen.getByRole('radio', { name: 'Record it' }));
    expect(screen.getByRole('timer').textContent).toBe('3:20');
    expect(screen.getByText(/Recording paused/)).toBeTruthy();
    await user.click(button('Carry on recording'));
    await screen.findByRole('button', { name: 'Stop recording' });
    await speak(150);
    await screen.findByRole('button', { name: 'Play your note' }); // it stops by itself at the limit
    expect(screen.getByRole('timer').textContent).toBe('5:00');
  });

  it('while Close my day sends the note it cannot be thrown away, and it goes once', async () => {
    const user = userEvent.setup();
    await openClose(user);
    await record(user);
    await user.click(button('Close my day'));
    expect(button('Redo').disabled).toBe(true);
    expect(button(/Sending/).disabled).toBe(true);
    await uploads[0]!.land('v1');
    expect(await screen.findByText(/^Jazaakumullahu khayran/)).toBeTruthy();
    expect(uploads).toHaveLength(1);
    expect(saved()).toEqual([['v1', '']]);
    await waitFor(() => expect(flash).toHaveBeenCalledTimes(1));
  });

  it('Redo means gone', async () => {
    const user = userEvent.setup();
    await openClose(user);
    await user.click(screen.getByRole('radio', { name: 'Good' }));
    await record(user);
    await user.click(button('Redo'));
    await user.click(button('Close my day'));
    expect(await screen.findByText(/^Jazaakumullahu khayran/)).toBeTruthy();
    expect(uploads).toHaveLength(0);
    expect(saved()).toEqual([[null, '']]);
  });

  it('closing in writing with a note not sent asks first, and the note never goes with it', async () => {
    const user = userEvent.setup();
    const view = await openClose(user);
    await record(user);
    await user.click(screen.getByRole('radio', { name: 'Write it' }));
    await user.type(screen.getByLabelText('Your reflection'), 'In writing');
    await user.click(button('Close my day'));
    expect(screen.getByRole('dialog', { name: 'Close without your voice note?' })).toBeTruthy();
    expect(journal.flushEntries).not.toHaveBeenCalled();
    await user.click(button('Go back to it'));
    expect(button('Play your note')).toBeTruthy();
    await user.click(screen.getByRole('radio', { name: 'Write it' }));
    await user.click(button('Close my day'));
    await user.click(button('Close without it'));
    expect(await screen.findByText(/^Jazaakumullahu khayran/)).toBeTruthy();
    expect(uploads).toHaveLength(0);
    expect(saved()).toEqual([[null, 'In writing']]);
    view.unmount();
    await openClose(user);
    expect(button('Start recording')).toBeTruthy(); // nothing is waiting
  });

  it('a refused file says so and brings the note back, to send again', async () => {
    const user = userEvent.setup();
    vi.mocked(journal.flushEntries).mockResolvedValueOnce({ sent: 0, streak: null, offline: false, refused: 1, refusedReason: 'wrong_file' });
    await openClose(user);
    await record(user);
    await user.click(button('Close my day'));
    await uploads[0]!.land('v1');
    expect((await screen.findByRole('alert')).textContent).toMatch(/^Your voice note couldn't be attached/);
    expect(button('Redo').disabled).toBe(false);
    await user.click(button('Close my day'));
    await uploads[1]!.land('v2');
    expect(await screen.findByText(/^Jazaakumullahu khayran/)).toBeTruthy();
    expect(saved()).toEqual([['v2', '']]);
  });

  it('a day that cannot be closed any more says so, with the way back', async () => {
    const user = userEvent.setup();
    vi.mocked(journal.flushEntries).mockResolvedValue({ sent: 0, streak: null, offline: false, refused: 1, refusedReason: 'day_out_of_range' });
    const { router } = await openClose(user);
    await record(user);
    await user.click(button('Close my day'));
    await uploads[0]!.land('v1');
    expect((await screen.findByRole('alert')).textContent).toBe("This day can't be closed any more.");
    expect(screen.getByRole('link', { name: 'Back to Today' })).toBeTruthy();
    expect(flash).not.toHaveBeenCalled(); // no "done" tick on a day that didn't close
    await user.click(screen.getByRole('link', { name: 'Back to Today' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/today'));
    expect(screen.queryByRole('dialog')).toBeNull(); // the day is over: no question about its note
  });

  it('no connection and a full phone: it says so, and leaving the page does not say the note is lost, as it still goes', async () => {
    const user = userEvent.setup();
    vi.mocked(journal.flushEntries).mockResolvedValue({ sent: 0, streak: null, offline: true, refused: 0, unkept: true });
    const { router } = await openClose(user);
    await record(user);
    await user.click(button('Close my day'));
    await uploads[0]!.land('v1');
    expect((await screen.findByRole('alert')).textContent).toMatch(/^We couldn't send this, and your phone has no room/);
    expect(saved()).toEqual([['v1', '']]);
    expect(flash).not.toHaveBeenCalled();
    const closing = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(closing);
    expect(closing.defaultPrevented).toBe(true); // closing the app would lose it
    await act(async () => { await router.navigate('/you'); });
    await waitFor(() => expect(router.state.location.pathname).toBe('/you'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('leaving with a note asks first. Leaving while it is being sent leaves the day open', async () => {
    const user = userEvent.setup();
    const { router } = await openClose(user);
    await record(user);
    await user.click(button('Close my day'));
    await act(async () => { await router.navigate('/you'); });
    const sheet = within(await screen.findByRole('dialog', { name: 'Leave without your voice note?' }));
    await user.click(sheet.getByRole('button', { name: 'Stay here' }));
    expect(router.state.location.pathname).toBe('/today/close');
    await act(async () => { await router.navigate('/you'); });
    await user.click(await screen.findByRole('button', { name: 'Leave without it' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/you'));
    await uploads[0]!.land('v1');
    expect(saved()).toEqual([]);
    expect(journal.flushEntries).not.toHaveBeenCalled();
  });

  it('a session that ends with a note in hand goes to sign-in, even with the question open', async () => {
    const user = userEvent.setup();
    const { router, queryClient, rerender } = await openClose(user);
    await record(user);
    await act(async () => { await router.navigate('/you'); });
    await screen.findByRole('dialog', { name: 'Leave without your voice note?' });
    rerender(
      <QueryClientProvider client={queryClient}>
        <AuthContext.Provider value={{ status: 'signed-out', user: null }}><RouterProvider router={router} /></AuthContext.Provider>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(router.state.location.pathname).toBe('/signin'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('with no note, and after closing with one, leaving asks nothing', async () => {
    const user = userEvent.setup();
    const { router } = await openClose(user);
    await record(user);
    await user.click(button('Close my day'));
    await uploads[0]!.land('v1');
    await screen.findByText(/^Jazaakumullahu khayran/);
    await act(async () => { await router.navigate('/you'); });
    expect(router.state.location.pathname).toBe('/you');
  });
});

describe('Family chat', () => {
  const KEY = familySpace.threadKey('fam-1');
  async function openFamily(user: User) {
    const view = renderApp('/community/family');
    view.queryClient.setQueryData(['my-family', TEST_SPACE.id, TEST_USER.id], { id: 'fam-1', name: 'Ihsan', members: [{ userId: TEST_USER.id, firstName: 'Amina', gender: 'sister' }], pairs: [] });
    view.queryClient.setQueryData(familySpace.familySpaceKey(TEST_SPACE.id, TEST_USER.id), { id: 'fam-1', name: 'Ihsan', target: 80, week_pct: 70, members: [] });
    view.queryClient.setQueryData(KEY, []);
    await user.click(await screen.findByRole('button', { name: 'Record a voice note' }));
    return view;
  }

  it('up to 5 minutes; sent once, posted once', async () => {
    const user = userEvent.setup();
    await openFamily(user);
    expect(screen.getByText('Up to 5:00')).toBeTruthy();
    await record(user);
    await user.click(button('Send'));
    await uploads[0]!.land('f1');
    expect(familySpace.postFamilyVoice).toHaveBeenCalledTimes(1);
    expect(button('Record a voice note')).toBeTruthy();
  });

  it('Cancel means gone, while it is being sent too', async () => {
    const user = userEvent.setup();
    await openFamily(user);
    await record(user);
    await user.click(button('Send'));
    await user.click(button('Cancel voice note'));
    await uploads[0]!.land('f1');
    expect(familySpace.postFamilyVoice).not.toHaveBeenCalled();
  });

  it('leaving while it is being sent asks. Stay: posted once. Leave: not posted', async () => {
    const user = userEvent.setup();
    const { router } = await openFamily(user);
    await record(user);
    await user.click(button('Send'));
    await act(async () => { await router.navigate('/community?tab=all'); });
    await user.click(await screen.findByRole('button', { name: 'Stay here' }));
    await uploads[0]!.land('f1');
    expect(familySpace.postFamilyVoice).toHaveBeenCalledTimes(1);
    await user.click(button('Record a voice note'));
    await record(user);
    await user.click(button('Send'));
    await act(async () => { await router.navigate('/community?tab=all'); });
    await user.click(await screen.findByRole('button', { name: 'Leave without it' }));
    await uploads[1]!.land('f2');
    // The Community page is loaded as they go, so it can take a moment on a slow machine.
    await waitFor(() => expect(router.state.location.pathname).toBe('/community'));
    expect(familySpace.postFamilyVoice).toHaveBeenCalledTimes(1);
  });

  it('sent while they were being asked: they go on, and it was posted', async () => {
    const user = userEvent.setup();
    const { router } = await openFamily(user);
    await record(user);
    await user.click(button('Send'));
    await act(async () => { await router.navigate('/community?tab=all'); });
    await screen.findByRole('dialog', { name: 'Leave without your voice note?' });
    await uploads[0]!.land('f1');
    await waitFor(() => expect(router.state.location.pathname).toBe('/community'));
    expect(familySpace.postFamilyVoice).toHaveBeenCalledTimes(1);
  });

  it('the post fails while they are being asked: they stay, and the note is still there', async () => {
    const user = userEvent.setup();
    const { router } = await openFamily(user);
    let refuse: (why: Error) => void = () => {};
    vi.mocked(familySpace.postFamilyVoice).mockImplementationOnce(() => new Promise((_done, fail) => { refuse = fail; }));
    await record(user);
    await user.click(button('Send'));
    await act(async () => { await router.navigate('/community?tab=all'); });
    await uploads[0]!.land('f1');
    expect((await screen.findByRole<HTMLButtonElement>('button', { name: 'Leave without it' })).disabled).toBe(true);
    await act(async () => { refuse(new Error('lost')); });
    await settle();
    expect(router.state.location.pathname).toBe('/community/family');
    await user.click(button('Stay here'));
    expect(button('Play your note')).toBeTruthy();
  });

  it('a cancelled note that lands late is not mixed up with the next one', async () => {
    const user = userEvent.setup();
    await openFamily(user);
    await record(user);
    await user.click(button('Send'));
    await user.click(button('Cancel voice note'));
    await user.click(button('Record a voice note'));
    await record(user);
    await user.click(button('Send'));
    await uploads[0]!.land('f1');
    expect(familySpace.postFamilyVoice).not.toHaveBeenCalled();
    await uploads[1]!.land('f2');
    expect(vi.mocked(familySpace.postFamilyVoice).mock.calls.map((c) => c[1])).toEqual(['f2']);
  });

  it('posted but the answer was lost: trying again finds it in the chat', async () => {
    const user = userEvent.setup();
    const { queryClient } = await openFamily(user);
    vi.mocked(familySpace.postFamilyVoice).mockRejectedValueOnce(new Error('lost'));
    await record(user);
    await user.click(button('Send'));
    await uploads[0]!.land('f1');
    expect((await screen.findByRole('alert')).textContent).toMatch(/^Couldn't send your voice note/);
    const there = [{ id: 'p1', author_id: TEST_USER.id, kind: 'text', body: '', created_at: '2027-03-10T20:00:00Z', voice_file_id: 'f1', voice: { duration_seconds: 4 } }];
    queryClient.getQueryCache().find({ queryKey: KEY })!.setOptions({ queryKey: KEY });
    const observer = queryClient.getQueryCache().find({ queryKey: KEY })!.observers[0]!;
    observer.options.queryFn = async () => there;
    await user.click(button('Send'));
    await settle();
    expect(uploads).toHaveLength(1);
    expect(familySpace.postFamilyVoice).toHaveBeenCalledTimes(1);
    expect(button('Record a voice note')).toBeTruthy();
  });
});
