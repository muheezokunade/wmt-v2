import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VoiceNotePlayer } from './VoiceNotePlayer';

// #830 (24 Dec): a link lasts 10 minutes, and now so can a note. When it runs out the player asks for a new one and goes on.
const play = vi.fn(async function (this: HTMLMediaElement) { fireEvent.play(this); });
beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(play);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
});
afterEach(() => { vi.restoreAllMocks(); play.mockClear(); });
const sound = () => document.querySelector('audio')!;

describe('VoiceNotePlayer when its link runs out', () => {
  it('asks for a new link once, then plays on from the same second', async () => {
    const onExpired = vi.fn();
    const view = render(<VoiceNotePlayer src="https://files.test/old" label="the voice note" onExpired={onExpired} />);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Play the voice note' })); });
    sound().currentTime = 412;
    await act(async () => { fireEvent.error(sound()); fireEvent.error(sound()); });
    expect(onExpired).toHaveBeenCalledTimes(1);
    view.rerender(<VoiceNotePlayer src="https://files.test/new" label="the voice note" onExpired={onExpired} />);
    sound().currentTime = 0;
    play.mockClear();
    await act(async () => { fireEvent.loadedMetadata(sound()); });
    expect(sound().currentTime).toBe(412);
    expect(play).toHaveBeenCalledTimes(1);
  });

  it("doesn't start by itself when it was paused", async () => {
    const onExpired = vi.fn();
    const view = render(<VoiceNotePlayer src="https://files.test/old" label="the voice note" onExpired={onExpired} />);
    await act(async () => { fireEvent.error(sound()); });
    view.rerender(<VoiceNotePlayer src="https://files.test/new" label="the voice note" onExpired={onExpired} />);
    await act(async () => { fireEvent.loadedMetadata(sound()); });
    expect(play).not.toHaveBeenCalled();
  });
});
