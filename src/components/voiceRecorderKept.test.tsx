// TEN-MINUTES (#830, 24 Dec): a note that wasn't sent stays on this phone under whoever recorded it, and for what. A send that
// fails keeps it; one that works lets it go. Someone else signed in on the same phone never sees it.
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { VoiceRecorder } from './VoiceRecorder';
import { keptNote } from '../lib/keptNote';

const store = vi.hoisted(() => ({ notes: new Map<string, { parts: Uint8Array[]; type: string; seconds: number }>(), forgot: [] as string[] }));
vi.mock('../lib/keptNote', () => ({
  keptNote: vi.fn(async (name: string) => store.notes.get(name) ?? null),
  forgetNote: vi.fn(async (name: string) => { store.forgot.push(name); store.notes.delete(name); }),
  keepPart: vi.fn(),
  STORAGE_WAIT_MS: 2000,
}));
vi.mock('../lib/opus/encoder', async (original) => ({ ...await original<object>(), canEncodeOpus: () => true }));

beforeEach(() => {
  store.notes.clear();
  store.forgot = [];
  URL.createObjectURL ??= () => 'blob:note';
  URL.revokeObjectURL ??= () => undefined;
  // Amina recorded 5:01 for her missed day and it was never sent.
  store.notes.set('amina item-1', { parts: [new Uint8Array([1, 2, 3])], type: 'audio/webm;codecs=opus', seconds: 301 });
});

const recorder = (keepAs: string, onSend: () => Promise<void>) =>
  render(<VoiceRecorder targetSeconds={300} minSeconds={300} keepAs={keepAs} onSend={onSend} audience="Everyone in WMT can hear this." />);

describe('TEN-MINUTES: a kept note', () => {
  it('is there again for the one who recorded it; a send that fails keeps it, one that works lets it go', async () => {
    const user = userEvent.setup();
    const onSend = vi.fn().mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce(undefined);
    recorder('amina item-1', onSend);
    expect(await screen.findByText(/^This is your note from before\. It hasn.t been sent yet\.$/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(onSend).toHaveBeenCalledTimes(1));
    expect(store.forgot).toEqual([]);
    expect(store.notes.has('amina item-1')).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(store.forgot).toEqual(['amina item-1']));
    expect(onSend.mock.calls[1]![0]).toMatchObject({ seconds: 301 });
  });

  it('someone else on the same phone, or the same person on another missed day, starts afresh', async () => {
    for (const name of ['halima item-1', 'amina item-2']) {
      const view = recorder(name, vi.fn());
      expect(await screen.findByRole('button', { name: 'Start recording' })).toBeTruthy();
      await act(async () => { await Promise.resolve(); });
      expect(screen.queryByText(/note from before/)).toBeNull();
      expect(screen.getByRole('timer').textContent).toBe('0:00');
      view.unmount();
    }
    expect(store.notes.has('amina item-1')).toBe(true);
  });

  it('storage that never answers holds Record off for 2 seconds at most, and a late answer is ignored', async () => {
    let answer: (note: unknown) => void = () => undefined;
    vi.mocked(keptNote).mockImplementationOnce(() => new Promise((resolve) => { answer = resolve as typeof answer; }));
    recorder('amina item-1', vi.fn());
    const record = await screen.findByRole('button', { name: 'Start recording' });
    expect((record as HTMLButtonElement).disabled).toBe(true);
    await waitFor(() => expect((record as HTMLButtonElement).disabled).toBe(false), { timeout: 3000 });
    await act(async () => { answer(store.notes.get('amina item-1')); await Promise.resolve(); });
    expect(screen.queryByText(/note from before/)).toBeNull();
    expect(screen.getByRole('timer').textContent).toBe('0:00');
  });
});
