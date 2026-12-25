/**
 * Ogg Opus in, WebM Opus out (F-07 voice size).
 *
 * The in-browser Opus encoder writes Ogg pages. iPhones play Opus in WebM (Safari 17.4 and
 * later) but Ogg support there is unconfirmed, so the packets are moved, unchanged, into a
 * WebM file. The audio is not re-encoded. The WebM file also gets its Duration, which
 * MediaRecorder's WebM files lack (players then show the length straight away).
 */

/** Packets from Ogg pages, joined across page boundaries (RFC 3533 lacing). */
export function oggPackets(bytes: Uint8Array): Uint8Array[] {
  const packets: Uint8Array[] = [];
  let pending: Uint8Array[] = [];
  let offset = 0;
  while (offset + 27 <= bytes.length) {
    if (bytes[offset] !== 0x4f || bytes[offset + 1] !== 0x67 || bytes[offset + 2] !== 0x67 || bytes[offset + 3] !== 0x53) {
      throw new Error(`Not an Ogg page at byte ${offset}`);
    }
    const segments = bytes[offset + 26] ?? 0;
    const table = bytes.subarray(offset + 27, offset + 27 + segments);
    let body = offset + 27 + segments;
    for (const lace of table) {
      pending.push(bytes.subarray(body, body + lace));
      body += lace;
      if (lace < 255) {
        packets.push(join(pending));
        pending = [];
      }
    }
    offset = body;
  }
  return packets;
}

function join(parts: Uint8Array[]): Uint8Array {
  if (parts.length === 1) return parts[0] ?? new Uint8Array();
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** Length of one Opus packet in 48 kHz samples, from its TOC byte (RFC 6716, 3.1). */
export function opusPacketSamples(packet: Uint8Array): number {
  const toc = packet[0] ?? 0;
  const config = toc >> 3;
  let frameSamples: number;
  if (config < 12) frameSamples = [480, 960, 1920, 2880][config % 4] ?? 960; // SILK 10/20/40/60 ms
  else if (config < 16) frameSamples = [480, 960][config % 2] ?? 960; // hybrid 10/20 ms
  else frameSamples = [120, 240, 480, 960][config % 4] ?? 960; // CELT 2.5/5/10/20 ms
  const code = toc & 0x03;
  const frames = code === 0 ? 1 : code === 3 ? (packet[1] ?? 0) & 0x3f : 2;
  return frameSamples * frames;
}

// --- EBML writing -----------------------------------------------------------------------

type Element = Uint8Array;

function sizeVint(size: number): Uint8Array {
  for (let length = 1; length <= 8; length += 1) {
    if (size < 2 ** (7 * length) - 1) {
      const out = new Uint8Array(length);
      let value = size;
      for (let i = length - 1; i >= 0; i -= 1) {
        out[i] = value & 0xff;
        value = Math.floor(value / 256);
      }
      out[0] = (out[0] ?? 0) | (0x80 >> (length - 1));
      return out;
    }
  }
  throw new Error('Element too large');
}

function element(id: number[], ...children: Uint8Array[]): Element {
  const body = join(children);
  return join([new Uint8Array(id), sizeVint(body.length), body]);
}

function uint(id: number[], value: number): Element {
  const bytes: number[] = [];
  let v = value;
  do {
    bytes.unshift(v & 0xff);
    v = Math.floor(v / 256);
  } while (v > 0);
  return element(id, new Uint8Array(bytes));
}

function float(id: number[], value: number): Element {
  const out = new Uint8Array(8);
  new DataView(out.buffer).setFloat64(0, value);
  return element(id, out);
}

const text = (id: number[], value: string): Element => element(id, new TextEncoder().encode(value));

const isHeader = (packet: Uint8Array) => ['OpusHead', 'OpusTags'].includes(new TextDecoder().decode(packet.subarray(0, 8)));

const CLUSTER_MS = 5000;

/** A WebM (Matroska) file holding the Opus packets of an Ogg Opus recording. */
export function oggOpusToWebm(ogg: Uint8Array): { webm: Uint8Array; seconds: number; channels: number } {
  const packets = oggPackets(ogg);
  const head = packets[0];
  if (!head || new TextDecoder().decode(head.subarray(0, 8)) !== 'OpusHead') throw new Error('Not an Ogg Opus stream');
  const channels = head[9] ?? 1;
  const preSkip = (head[10] ?? 0) | ((head[11] ?? 0) << 8);
  // After OpusHead and OpusTags. A note carried on after a call is two recordings end to end, so there can be a second pair.
  const audio = packets.filter((packet, i) => i > 1 && !isHeader(packet));

  const clusters: Element[] = [];
  let samples = 0;
  let clusterStartMs = 0;
  let blocks: Element[] = [];
  for (const packet of audio) {
    const ms = Math.round((samples * 1000) / 48000);
    if (blocks.length && ms - clusterStartMs >= CLUSTER_MS) {
      clusters.push(element([0x1f, 0x43, 0xb6, 0x75], uint([0xe7], clusterStartMs), ...blocks));
      blocks = [];
    }
    if (!blocks.length) clusterStartMs = ms;
    const relative = ms - clusterStartMs;
    const header = new Uint8Array([0x81, (relative >> 8) & 0xff, relative & 0xff, 0x80]); // track 1, keyframe
    blocks.push(element([0xa3], header, packet));
    samples += opusPacketSamples(packet);
  }
  if (blocks.length) clusters.push(element([0x1f, 0x43, 0xb6, 0x75], uint([0xe7], clusterStartMs), ...blocks));

  const durationMs = Math.max(0, ((samples - preSkip) * 1000) / 48000);

  const ebml = element(
    [0x1a, 0x45, 0xdf, 0xa3],
    uint([0x42, 0x86], 1),
    uint([0x42, 0xf7], 1),
    uint([0x42, 0xf2], 4),
    uint([0x42, 0xf3], 8),
    text([0x42, 0x82], 'webm'),
    uint([0x42, 0x87], 4),
    uint([0x42, 0x85], 2),
  );
  const info = element(
    [0x15, 0x49, 0xa9, 0x66],
    uint([0x2a, 0xd7, 0xb1], 1_000_000),
    text([0x4d, 0x80], 'WMT'),
    text([0x57, 0x41], 'WMT'),
    float([0x44, 0x89], durationMs),
  );
  const tracks = element(
    [0x16, 0x54, 0xae, 0x6b],
    element(
      [0xae],
      uint([0xd7], 1),
      uint([0x73, 0xc5], 1),
      uint([0x83], 2),
      text([0x86], 'A_OPUS'),
      element([0x63, 0xa2], head),
      uint([0x56, 0xaa], Math.round((preSkip / 48000) * 1e9)),
      uint([0x56, 0xbb], 80_000_000),
      element([0xe1], float([0xb5], 48000), uint([0x9f], channels)),
    ),
  );
  const segment = element([0x18, 0x53, 0x80, 0x67], info, tracks, ...clusters);
  return { webm: join([ebml, segment]), seconds: durationMs / 1000, channels };
}
