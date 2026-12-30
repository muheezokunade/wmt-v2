import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { VoiceNoteFile } from './VoiceNoteFile';

// 30 Dec: a member tapped Play on their own voice note, nothing on the screen changed, and every tap added another copy of it.
const fileLink = vi.hoisted(() => vi.fn<(id: string) => Promise<string>>());
vi.mock('../lib/files', () => ({ fileLink }));
const play = vi.fn(async function (this: HTMLMediaElement) { fireEvent.play(this); });
const pause = vi.fn(function (this: HTMLMediaElement) { fireEvent.pause(this); });
beforeEach(() => {
  fileLink.mockImplementation(async (id) => `https://files.test/${id}`);
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(play);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(pause);
});
afterEach(() => { vi.restoreAllMocks(); [fileLink, play, pause].forEach((f) => f.mockReset()); play.mockImplementation(async function (this: HTMLMediaElement) { fireEvent.play(this); }); pause.mockImplementation(function (this: HTMLMediaElement) { fireEvent.pause(this); }); });
const sounds = () => document.querySelectorAll('audio');
const tap = (name: RegExp) => act(async () => { fireEvent.click(screen.getByRole('button', { name })); });

it('plays on the first tap, pauses on the second, and never makes a second sound', async () => {
  render(<VoiceNoteFile id="a" label="your voice note" seconds={60} />);
  expect(sounds()).toHaveLength(0);
  expect(fileLink).not.toHaveBeenCalled();
  await tap(/^Play your/);
  expect(play).toHaveBeenCalledTimes(1);
  await tap(/^Pause your/);
  expect(pause).toHaveBeenCalledTimes(1);
  await tap(/^Play your/);
  expect(sounds()).toHaveLength(1);
  expect(fileLink).toHaveBeenCalledTimes(1);
});

it('takes no more taps while the link is on its way', async () => {
  let arrive: (url: string) => void = () => {};
  fileLink.mockImplementation(() => new Promise((done) => { arrive = done; }));
  render(<VoiceNoteFile id="a" label="your voice note" seconds={60} />);
  await tap(/^Play your/);
  const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Loading your voice note' });
  expect(button.disabled).toBe(true);
  for (let i = 0; i < 11; i += 1) fireEvent.click(button);
  await act(async () => arrive('https://files.test/a'));
  expect(fileLink).toHaveBeenCalledTimes(1);
  expect(play).toHaveBeenCalledTimes(1);
});

it('starting one pauses the other', async () => {
  render(<><VoiceNoteFile id="a" label="the first note" /><VoiceNoteFile id="b" label="the second note" /></>);
  await tap(/^Play the first/);
  await tap(/^Play the second/);
  expect(pause).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('button', { name: 'Play the first note' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Pause the second note' })).toBeTruthy();
});

it('says so when there is no link, and a tap tries again', async () => {
  fileLink.mockRejectedValueOnce(new Error('network'));
  render(<VoiceNoteFile id="a" label="your voice note" />);
  await tap(/^Play your/);
  expect(screen.getByRole('alert').textContent).toMatch(/won't play right now/);
  await tap(/^Play your/);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(play).toHaveBeenCalledTimes(1);
});

it('asks once for a new link when the file fails, then says so', async () => {
  let n = 0;
  fileLink.mockImplementation(async (id) => `https://files.test/${id}/${(n += 1)}`);
  render(<VoiceNoteFile id="a" label="your voice note" />);
  await tap(/^Play your/);
  await act(async () => { fireEvent.error(sounds()[0]!); });
  expect(fileLink).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole('alert')).toBeNull();
  await act(async () => { fireEvent.error(sounds()[0]!); });
  expect(fileLink).toHaveBeenCalledTimes(2);
  expect(screen.getByRole('alert')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Play your voice note' })).toBeTruthy();
});

it('is never left dead by the same link twice: it says so, and the next tap plays', async () => {
  render(<VoiceNoteFile id="a" label="your voice note" />);
  await tap(/^Play your/);
  await act(async () => { fireEvent.error(sounds()[0]!); });
  expect(screen.getByRole('alert')).toBeTruthy();
  await tap(/^Play your/);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(play).toHaveBeenCalledTimes(2);
});
