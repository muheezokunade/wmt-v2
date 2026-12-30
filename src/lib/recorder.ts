/**
 * Recording settings for voice notes (F-07, 01 Engineering Design 9): Opus at about 24 kbps,
 * so a 5-minute reflection is under 1 MB and a full 10 minutes is about 1.8 MB. Older iPhones without WebM recording fall back to AAC
 * in MP4 at the same requested bitrate.
 */

export const VOICE_BITRATE = 24_000;
export const MAX_VOICE_SECONDS = 600;
export const ONE_MB = 1024 * 1024;

const PREFERRED_TYPES = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4;codecs=mp4a.40.2', 'audio/mp4'];

/** The first recording format this browser supports, or null if it cannot record. */
export function pickRecordingType(
  isSupported: (type: string) => boolean = (type) =>
    typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(type),
): string | null {
  return PREFERRED_TYPES.find((type) => isSupported(type)) ?? null;
}

/** Size of the audio itself at the target bitrate; containers add a little on top. */
export function expectedBytes(seconds: number): number {
  return Math.ceil((seconds * VOICE_BITRATE) / 8);
}

export function recorderOptions(type: string): MediaRecorderOptions {
  return { mimeType: type, audioBitsPerSecond: VOICE_BITRATE };
}

/** Mono, with the browser's echo and noise clean-up: speech, not music. */
export const MIC_CONSTRAINTS: MediaStreamConstraints = {
  audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
};

/** The recorder's waveform holds the last `most` levels: once it's full, a new one moves the rest along, so it never stops while they speak. */
export const addLevel = (levels: readonly number[], level: number, most: number): number[] => [...levels, level].slice(-most);
