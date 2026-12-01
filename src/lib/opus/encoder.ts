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

export class OpusEncoder {
  private readonly worker: Worker;
  private readonly pages: Uint8Array[] = [];
  private readonly ready: Promise<void>;
  private finished: (() => void) | null = null;
  private failed: ((error: Error) => void) | null = null;

  constructor(inputSampleRate: number, bitrate = OPUS_BITRATE) {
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
      else if (data.message === 'page') this.pages.push(data.page);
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
    const total = this.pages.reduce((n, p) => n + p.length, 0);
    const ogg = new Uint8Array(total);
    let at = 0;
    for (const page of this.pages) {
      ogg.set(page, at);
      at += page.length;
    }
    const { webm, seconds } = oggOpusToWebm(ogg);
    return { blob: new Blob([webm], { type: 'audio/webm' }), seconds };
  }

  cancel(): void {
    this.worker.terminate();
  }
}
