import { describe, expect, it } from 'vitest';
import { oggOpusToWebm, oggPackets, opusPacketSamples } from './container';

/** One Ogg page (CRC left at 0: the parser doesn't check it). */
function page(packets: Uint8Array[]): Uint8Array {
  const lacing: number[] = [];
  for (const p of packets) {
    let n = p.length;
    while (n >= 255) {
      lacing.push(255);
      n -= 255;
    }
    lacing.push(n);
  }
  const header = new Uint8Array(27 + lacing.length);
  header.set([0x4f, 0x67, 0x67, 0x53]);
  header[26] = lacing.length;
  header.set(lacing, 27);
  const body = packets.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(header.length + body);
  out.set(header);
  let at = header.length;
  for (const p of packets) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};

const opusHead = (preSkip: number) => {
  const head = new Uint8Array(19);
  head.set(new TextEncoder().encode('OpusHead'));
  head[8] = 1; // version
  head[9] = 1; // mono
  head[10] = preSkip & 0xff;
  head[11] = preSkip >> 8;
  return head;
};
const opusTags = new TextEncoder().encode('OpusTags\0\0\0\0\0\0\0\0');
/** CELT, 20 ms, one frame: TOC config 31, code 0. */
const frame = (size: number) => {
  const p = new Uint8Array(size);
  p[0] = (31 << 3) | 0;
  return p;
};

describe('Ogg Opus to WebM (F-07 voice size)', () => {
  it('reads packets across lacing, including one longer than 255 bytes', () => {
    const ogg = concat(page([opusHead(312)]), page([opusTags]), page([frame(60), frame(300), frame(40)]));
    const packets = oggPackets(ogg);
    expect(packets.map((p) => p.length)).toEqual([19, 16, 60, 300, 40]);
  });

  it('knows how long each Opus packet is from its TOC byte', () => {
    expect(opusPacketSamples(frame(10))).toBe(960); // 20 ms
    expect(opusPacketSamples(new Uint8Array([(1 << 3) | 0]))).toBe(960); // SILK 20 ms
    expect(opusPacketSamples(new Uint8Array([(31 << 3) | 3, 3]))).toBe(2880); // 3 frames of 20 ms
  });

  it('joins a note carried on after a call: two recordings end to end, one file with both lengths and one header', () => {
    const part = (n: number) => concat(page([opusHead(312)]), page([opusTags]), page(Array.from({ length: n }, () => frame(60))));
    const { webm, seconds } = oggOpusToWebm(concat(part(200), part(100)));
    expect(seconds).toBeCloseTo(6, 1); // 4 s and 2 s
    expect(new TextDecoder('latin1').decode(webm).split('OpusHead')).toHaveLength(2);
    expect(new TextDecoder('latin1').decode(webm)).not.toContain('OpusTags');
  });

  it('writes a WebM Opus file with the right duration and the audio unchanged', () => {
    const frames = Array.from({ length: 500 }, (_, i) => frame(55 + (i % 7))); // 10 s of 20 ms frames
    const ogg = concat(page([opusHead(312)]), page([opusTags]), page(frames.slice(0, 250)), page(frames.slice(250)));
    const { webm, seconds, channels } = oggOpusToWebm(ogg);
    expect(Array.from(webm.subarray(0, 4))).toEqual([0x1a, 0x45, 0xdf, 0xa3]); // EBML
    const text = new TextDecoder('latin1').decode(webm);
    expect(text).toContain('webm');
    expect(text).toContain('A_OPUS');
    expect(text).toContain('OpusHead');
    expect(channels).toBe(1);
    expect(seconds).toBeCloseTo((500 * 960 - 312) / 48000, 3);
    // Every audio byte is carried over; WebM adds about 6 bytes per frame (about 10% at 24 kbps).
    const audioBytes = frames.reduce((n, f) => n + f.length, 0);
    expect(webm.length).toBeGreaterThan(audioBytes);
    expect(webm.length).toBeLessThan(audioBytes * 1.15); // about 6 bytes per 20 ms frame
  });

  it('refuses something that is not Ogg Opus', () => {
    expect(() => oggOpusToWebm(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28]))).toThrow();
  });
});
