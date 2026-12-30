// The waveform keeps moving after its length ("up to 5:00" with bars for the first minute), and a note carried on keeps its bars.
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VoiceRecorder } from './VoiceRecorder';

const fake = vi.hoisted(() => ({ loud: 0, node: null as null | { onaudioprocess: ((e: unknown) => void) | null }, kept: null as unknown }));
vi.mock('../lib/keptNote', () => ({ keptNote: async () => fake.kept, forgetNote: async () => undefined, keepPart: () => undefined, STORAGE_WAIT_MS: 2000 }));
vi.mock('../lib/opus/encoder', () => ({
  canEncodeOpus: () => true,
  noteFrom: () => ({ blob: new Blob(['x']), seconds: 30 }),
  OpusEncoder: class { whenReady = async () => undefined; encode() {} cancel() {} finish = async () => ({ blob: new Blob(['x']) }); },
}));

const RATE = 48_000;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'performance'] });
  fake.loud = 0;
  fake.kept = null;
  const track = { stop() {}, addEventListener() {}, readyState: 'live', muted: false };
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [track], getAudioTracks: () => [track] }) } }));
  vi.stubGlobal('AudioContext', class {
    sampleRate = RATE; state = 'running'; destination = {}; onstatechange = null;
    resume = async () => undefined; close = async () => undefined;
    createMediaStreamSource = () => ({ connect() {} });
    createAnalyser = () => ({ fftSize: 512, getByteTimeDomainData: (a: Uint8Array) => a.fill(128 + fake.loud) });
    createScriptProcessor = () => { fake.node = { onaudioprocess: null }; return Object.assign(fake.node, { connect() {}, disconnect() {} }); };
  });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

/** Speaks for some seconds, at a loudness. */
async function speak(seconds: number, loud: number) {
  fake.loud = loud;
  for (let i = 0; i < seconds; i++) await act(async () => {
    fake.node!.onaudioprocess!({ inputBuffer: { getChannelData: () => new Float32Array(RATE) } });
    await vi.advanceTimersByTimeAsync(1000);
  });
}
const heights = (box: HTMLElement) => [...box.querySelectorAll<HTMLElement>('[class*="wave"] span')].map((b) => parseInt(b.style.height, 10));
const start = async (name: string) => { await act(async () => { await vi.advanceTimersByTimeAsync(10); }); fireEvent.click(screen.getByRole('button', { name })); await act(async () => { await vi.advanceTimersByTimeAsync(10); }); };

describe('VoiceRecorder’s waveform', () => {
  it('goes on after the first minute: the newest is at the right, and it follows the voice', async () => {
    const { container } = render(<VoiceRecorder targetSeconds={60} minSeconds={1} maxSeconds={300} onSend={vi.fn()} />);
    await start('Start recording');
    await speak(66, 4);
    const quiet = heights(container);
    expect(quiet).toHaveLength(34);
    expect(new Set(quiet).size).toBe(1);
    await speak(20, 30);
    const now = heights(container);
    expect(now).toHaveLength(34);
    expect(now[33]).toBeGreaterThan(now[0]!);
    await speak(70, 4);
    expect(new Set(heights(container))).toEqual(new Set(quiet));
  });

  it('a note carried on from before keeps its bars, and the new ones follow', async () => {
    fake.kept = { parts: [new Uint8Array([1])], type: 'pages', seconds: 30 };
    const { container } = render(<VoiceRecorder targetSeconds={60} minSeconds={60} keepAs="made-up" onSend={vi.fn()} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    await start('Carry on recording');
    await speak(10, 40);
    const now = heights(container);
    expect(new Set(now.slice(0, 16)).size).toBe(1);
    expect(now[18]).toBeGreaterThan(now[0]!);
  });
});
