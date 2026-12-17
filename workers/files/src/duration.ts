/**
 * AUD-02: how long a voice note is, read from the file rather than from the app's ?seconds=.
 *
 *   WebM:  Segment > Info > Duration × TimecodeScale (the app's encoder always writes it; MediaRecorder's
 *          live WebM files have none).
 *   Ogg:   the last page's granule position less the Opus pre-skip, at 48 kHz.
 *   MP4:   moov > mvhd duration / timescale (older iPhones' AAC).
 *
 * Returns null when the file doesn't say. A header is written by whoever made the file, so the length
 * is never trusted on its own: the Worker also needs enough bytes for it (MIN_VOICE_BYTES_PER_SECOND).
 */

/** A fifth of the 24 kbps the app records at (3,000 bytes a second): quiet speech stays well above it. */
/**
 * The audio in a file is always a little shorter than the app's clock (the last part-filled buffer is
 * dropped, a busy phone drops more). Within this many seconds, the app's figure stands, so a full 5:00
 * note isn't refused as 4:59. Faking still needs real audio of nearly that length.
 */
export const CLOCK_SLACK_SECONDS = 3;

export const MIN_VOICE_BYTES_PER_SECOND = 600;

export function voiceSeconds(mime: string, bytes: Uint8Array): number | null {
  // A length of 0 means the file doesn't say (older iPhones' Safari writes 0 in its MP4s).
  const said = (seconds: number | null) => (seconds !== null && seconds > 0 ? seconds : null);
  try {
    if (mime === 'audio/webm') return said(webmSeconds(bytes));
    if (mime === 'audio/ogg') return said(oggSeconds(bytes));
    if (mime === 'audio/mp4') return said(mp4Seconds(bytes));
  } catch {
    // A file we can't read says nothing about its length.
  }
  return null;
}

// --- WebM (EBML) ---------------------------------------------------------------------------------

/** A variable-length integer at `at`: its length, its value without the marker bit, and whether all bits are 1 ("unknown"). */
function vint(bytes: Uint8Array, at: number, keepMarker: boolean): { length: number; value: number; unknown: boolean } | null {
  const first = bytes[at];
  if (first === undefined || first === 0) return null;
  let length = 1;
  while (length <= 8 && !(first & (0x80 >> (length - 1)))) length += 1;
  if (length > 8 || at + length > bytes.length) return null;
  let value = keepMarker ? first : first & (0xff >> length);
  let allOnes = (first & (0xff >> length)) === 0xff >> length;
  for (let i = 1; i < length; i += 1) {
    value = value * 256 + (bytes[at + i] ?? 0);
    if (bytes[at + i] !== 0xff) allOnes = false;
  }
  return { length, value, unknown: allOnes };
}

const SEGMENT = 0x18538067;
const INFO = 0x1549a966;
const TIMECODE_SCALE = 0x2ad7b1;
const DURATION = 0x4489;

function webmSeconds(bytes: Uint8Array): number | null {
  // Children of [start, end): look for the Segment, then its Info, then Duration and TimecodeScale.
  const find = (start: number, end: number, want: number): { body: number; end: number } | null => {
    let at = start;
    while (at < end) {
      const id = vint(bytes, at, true);
      if (!id) return null;
      const size = vint(bytes, at + id.length, false);
      if (!size) return null;
      const body = at + id.length + size.length;
      const close = size.unknown ? end : body + size.value;
      if (id.value === want) return { body, end: Math.min(close, end) };
      if (size.unknown) return null; // can't step over an element of unknown size
      at = close;
    }
    return null;
  };
  const segment = find(0, bytes.length, SEGMENT);
  if (!segment) return null;
  const info = find(segment.body, segment.end, INFO);
  if (!info) return null;
  let scale = 1_000_000;
  let duration: number | null = null;
  let at = info.body;
  while (at < info.end) {
    const id = vint(bytes, at, true);
    const size = id && vint(bytes, at + id.length, false);
    if (!id || !size) return null;
    const body = at + id.length + size.length;
    const view = new DataView(bytes.buffer, bytes.byteOffset + body, size.value);
    if (id.value === TIMECODE_SCALE) {
      scale = 0;
      for (let i = 0; i < size.value; i += 1) scale = scale * 256 + (bytes[body + i] ?? 0);
    }
    if (id.value === DURATION) duration = size.value === 8 ? view.getFloat64(0) : size.value === 4 ? view.getFloat32(0) : null;
    at = body + size.value;
  }
  return duration === null || !Number.isFinite(duration) ? null : (duration * scale) / 1e9;
}

// --- Ogg Opus ------------------------------------------------------------------------------------

function oggSeconds(bytes: Uint8Array): number | null {
  const isPage = (at: number) => bytes[at] === 0x4f && bytes[at + 1] === 0x67 && bytes[at + 2] === 0x67 && bytes[at + 3] === 0x53;
  if (!isPage(0)) return null;
  // The first page's packet is OpusHead; its pre-skip is little-endian at byte 10.
  const head = 27 + (bytes[26] ?? 0);
  const magic = String.fromCharCode(...bytes.subarray(head, head + 8));
  if (magic !== 'OpusHead') return null;
  const preSkip = (bytes[head + 10] ?? 0) | ((bytes[head + 11] ?? 0) << 8);
  for (let at = bytes.length - 27; at >= 0; at -= 1) {
    if (!isPage(at)) continue;
    const view = new DataView(bytes.buffer, bytes.byteOffset + at + 6, 8);
    const low = view.getUint32(0, true);
    const high = view.getUint32(4, true);
    if (low === 0xffffffff && high === 0xffffffff) continue; // no packet ends on this page
    return Math.max(0, high * 2 ** 32 + low - preSkip) / 48_000;
  }
  return null;
}

// --- MP4 -----------------------------------------------------------------------------------------

function mp4Seconds(bytes: Uint8Array): number | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const box = (start: number, end: number, type: string): { body: number; end: number } | null => {
    let at = start;
    while (at + 8 <= end) {
      let size = view.getUint32(at);
      const name = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
      let header = 8;
      if (size === 1) {
        if (at + 16 > end) return null;
        size = view.getUint32(at + 8) * 2 ** 32 + view.getUint32(at + 12);
        header = 16;
      } else if (size === 0) size = end - at;
      if (size < header) return null;
      if (name === type) return { body: at + header, end: Math.min(at + size, end) };
      at += size;
    }
    return null;
  };
  const moov = box(0, bytes.length, 'moov');
  const mvhd = moov && box(moov.body, moov.end, 'mvhd');
  if (!mvhd) return null;
  const version = bytes[mvhd.body];
  if (version === 1) {
    const scale = view.getUint32(mvhd.body + 20);
    const duration = view.getUint32(mvhd.body + 24) * 2 ** 32 + view.getUint32(mvhd.body + 28);
    return scale ? duration / scale : null;
  }
  const scale = view.getUint32(mvhd.body + 12);
  return scale ? view.getUint32(mvhd.body + 16) / scale : null;
}
