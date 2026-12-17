// @vitest-environment node
// AUD-02: the files Worker reads a voice note's length from the file itself.
import { describe, expect, it } from 'vitest';
import { oggOpusToWebm } from '../../../src/lib/opus/container';
import { voiceSeconds } from './duration';

/** One Ogg page: header, segment table, body. Granule as a 64-bit little-endian number. */
function oggPage(granule: bigint, body: Uint8Array, flags = 0, seq = 0): Uint8Array {
  const segments: number[] = [];
  let left = body.length;
  while (left >= 255) { segments.push(255); left -= 255; }
  segments.push(left);
  const page = new Uint8Array(27 + segments.length + body.length);
  page.set([0x4f, 0x67, 0x67, 0x53, 0, flags]);
  new DataView(page.buffer).setBigUint64(6, granule, true);
  new DataView(page.buffer).setUint32(18, seq, true);
  page[26] = segments.length;
  page.set(segments, 27);
  page.set(body, 27 + segments.length);
  return page;
}
function join(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
/** An Ogg Opus file of `seconds`, with 20 ms packets (TOC byte 0xf8: CELT FB 20 ms, one frame). */
function oggOpus(seconds: number, preSkip = 312): Uint8Array {
  const head = new Uint8Array(19);
  head.set([...'OpusHead'].map((c) => c.charCodeAt(0)));
  head[8] = 1; head[9] = 1;
  new DataView(head.buffer).setUint16(10, preSkip, true);
  new DataView(head.buffer).setUint32(12, 48000, true);
  const tags = new Uint8Array([...'OpusTags'].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 0, 0, 0, 0, 0]));
  const pages = [oggPage(0n, head, 2, 0), oggPage(0n, tags, 0, 1)];
  const packets = Math.round(seconds * 50);
  for (let i = 1; i <= packets; i += 1) {
    pages.push(oggPage(BigInt(preSkip + i * 960), new Uint8Array([0xf8, 1, 2, 3]), i === packets ? 4 : 0, i + 1));
  }
  return join(pages);
}
function mp4(seconds: number, version: 0 | 1 = 0): Uint8Array {
  const ftyp = new Uint8Array(16); ftyp.set([0, 0, 0, 16, ...[...'ftypM4A '].map((c) => c.charCodeAt(0))]);
  const body = new Uint8Array(version === 1 ? 112 : 100);
  const v = new DataView(body.buffer);
  body[0] = version;
  if (version === 1) { v.setUint32(20, 44100); v.setUint32(24, 0); v.setUint32(28, seconds * 44100); }
  else { v.setUint32(12, 1000); v.setUint32(16, seconds * 1000); }
  const mvhd = new Uint8Array(8 + body.length); new DataView(mvhd.buffer).setUint32(0, mvhd.length); mvhd.set([...'mvhd'].map((c) => c.charCodeAt(0)), 4); mvhd.set(body, 8);
  const moov = new Uint8Array(8 + mvhd.length); new DataView(moov.buffer).setUint32(0, moov.length); moov.set([...'moov'].map((c) => c.charCodeAt(0)), 4); moov.set(mvhd, 8);
  return join([ftyp, moov]);
}

describe('AUD-02: a voice note\'s length comes from the file', () => {
  it('reads the Duration the app\'s encoder writes into its WebM files', () => {
    const { webm, seconds } = oggOpusToWebm(oggOpus(300));
    expect(seconds).toBeCloseTo(300, 1);
    expect(voiceSeconds('audio/webm', webm)).toBeCloseTo(300, 1);
    expect(voiceSeconds('audio/webm', oggOpusToWebm(oggOpus(12.5)).webm)).toBeCloseTo(12.5, 1);
  });

  it('reads an Ogg Opus file\'s last granule, less its pre-skip', () => {
    expect(voiceSeconds('audio/ogg', oggOpus(300))).toBeCloseTo(300, 2);
    expect(voiceSeconds('audio/ogg', oggOpus(130, 3840))).toBeCloseTo(130, 2);
  });

  it('reads an MP4\'s mvhd, both versions', () => {
    expect(voiceSeconds('audio/mp4', mp4(300))).toBe(300);
    expect(voiceSeconds('audio/mp4', mp4(125, 1))).toBe(125);
  });

  it('treats a length of 0 as "doesn\'t say" (older iPhones\' Safari writes 0 in its MP4s)', () => {
    expect(voiceSeconds('audio/mp4', mp4(0))).toBeNull();
    expect(voiceSeconds('audio/mp4', mp4(0, 1))).toBeNull();
  });

  it('says nothing (null) about a file that doesn\'t say, or isn\'t what it claims', () => {
    // MediaRecorder's live WebM: an EBML header and a Segment of unknown size with no Info.
    const live = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x80, 0x18, 0x53, 0x80, 0x67, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x1f, 0x43, 0xb6, 0x75, 0x80]);
    expect(voiceSeconds('audio/webm', live)).toBeNull();
    expect(voiceSeconds('audio/webm', new Uint8Array([0x1a, 0x45, 0xdf, 0xa3]))).toBeNull();
    expect(voiceSeconds('audio/ogg', new Uint8Array(64))).toBeNull();
    expect(voiceSeconds('audio/mp4', new Uint8Array(64))).toBeNull();
    expect(voiceSeconds('audio/mp4', oggOpus(5))).toBeNull();
    expect(voiceSeconds('image/png', oggOpus(5))).toBeNull();
  });
});
