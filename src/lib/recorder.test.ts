import { describe, expect, it } from 'vitest';
import { MAX_VOICE_SECONDS, ONE_MB, VOICE_BITRATE, expectedBytes, pickRecordingType, recorderOptions } from './recorder';

describe('voice note recording settings (F-07)', () => {
  it('records Opus at 24 kbps, so 5 minutes of audio is about 0.86 MB and 10 about 1.7', () => {
    expect(VOICE_BITRATE).toBe(24_000);
    expect(MAX_VOICE_SECONDS).toBe(600);
    expect(expectedBytes(MAX_VOICE_SECONDS)).toBeLessThan(2 * ONE_MB);
    expect(expectedBytes(300)).toBe(900_000);
    expect(expectedBytes(300)).toBeLessThan(ONE_MB);
    expect(recorderOptions('audio/webm;codecs=opus')).toEqual({ mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 24_000 });
  });

  it('prefers WebM Opus, then Ogg Opus, then MP4 for older iPhones', () => {
    expect(pickRecordingType(() => true)).toBe('audio/webm;codecs=opus');
    expect(pickRecordingType((t) => t.startsWith('audio/ogg'))).toBe('audio/ogg;codecs=opus');
    expect(pickRecordingType((t) => t.startsWith('audio/mp4'))).toBe('audio/mp4;codecs=mp4a.40.2');
    expect(pickRecordingType(() => false)).toBeNull();
  });
});
