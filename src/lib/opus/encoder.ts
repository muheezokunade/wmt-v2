import encoderUrl from 'opus-recorder/dist/encoderWorker.min.js?url';
import { oggOpusToWebm } from './container';

/**
 * Opus encoding in the browser (libopus in WebAssembly, from opus-recorder, MIT), so a voice
 * note is the same size on every phone: iPhone's built-in recorder ignores the bitrate asked
 * for (F-07 phone check: about 49 kbps). The worker file (~180 KB compressed) is fetched only
 * when someone records, and is not part of the first screen or the offline cache.
 */

export const OPUS_BITRATE = 24_000;

type WorkerMessage = { message: 'ready' | 'done' | 'flushed' } | { message: 'page'; page: Uint8Array };

export function canEncodeOpus(): boolean {
  return typeof WebAssembly === 'object' && typeof Worker !== 'undefined' && typeof AudioContext !== 'undefined';
}

/** The playable file from the encoder's pages, finished or not. */
export function noteFrom(pages: Uint8Array[]): { blob: Blob; seconds: number } {
  const ogg = new Uint8Array(pages.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const page of pages) {
    ogg.set(page, at);
    at += page.length;
  }
  const { webm, seconds } = oggOpusToWebm(ogg);
  return { blob: new Blob([webm], { type: 'audio/webm' }), seconds };
}

export class OpusEncoder {
  private readonly worker: Worker;
  private readonly pages: Uint8Array[];
  private readonly ready: Promise<void>;
  private finished: (() => void) | null = null;
  private failed: ((error: Error) => void) | null = null;

  /** `before`: a note this one carries on from. `onPage`: each new piece as it's ready, about one a second. */
  constructor(inputSampleRate: number, before: Uint8Array[] = [], onPage?: (page: Uint8Array) => void, bitrate = OPUS_BITRATE) {
    this.pages = [...before];
    this.worker = new Worker(encoderUrl);
    let markReady: () => void = () => undefined;
    let markFailed: (error: Error) => void = () => undefined;
    this.ready = new Promise<void>((resolve, reject) => {
      markReady = resolve;
      markFailed = reject;
    });
    this.worker.onerror = (event) => {
      const error = new Error(event.message || 'Opus encoder failed');
      markFailed(error);
      this.failed?.(error);
    };
    this.worker.onmessage = ({ data }: MessageEvent<WorkerMessage>) => {
      if (data.message === 'ready') markReady();
      else if (data.message === 'page') { this.pages.push(data.page); onPage?.(data.page); }
      else if (data.message === 'done') this.finished?.();
    };
    this.worker.postMessage({
      command: 'init',
      originalSampleRate: inputSampleRate,
      encoderSampleRate: 48000,
      encoderApplication: 2048, // voice
      encoderFrameSize: 20,
      encoderComplexity: 10,
      encoderBitRate: bitrate,
      numberOfChannels: 1,
      maxFramesPerPage: 40,
      resampleQuality: 3,
      bufferLength: 4096,
    });
    void this.ready.then(() => this.worker.postMessage({ command: 'getHeaderPages' }), () => undefined);
  }

  whenReady(): Promise<void> {
    return this.ready;
  }

  /** Mono samples at the input sample rate. */
  encode(samples: Float32Array): void {
    this.worker.postMessage({ command: 'encode', buffers: [samples] });
  }

  /** Ends the stream; resolves with a WebM Opus file. */
  async finish(): Promise<{ blob: Blob; seconds: number }> {
    await this.ready;
    await new Promise<void>((resolve, reject) => {
      this.finished = resolve;
      this.failed = reject;
      this.worker.postMessage({ command: 'done' });
    });
    this.worker.terminate();
    return noteFrom(this.pages);
  }

  cancel(): void {
    this.worker.terminate();
  }
}
