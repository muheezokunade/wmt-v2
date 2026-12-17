import type { MedalDesign, Metal } from '../../lib/medals';
import { edge } from './shape';

/**
 * G-18: draws a medal's two sides. Each side is a picture of its colours, and a map of its height, from which the
 * light works out every raised edge. Original designs; nothing is downloaded.
 */
export const ART = 768;
export type Side = { colour: HTMLCanvasElement; relief: Uint8Array };

const METALS: Record<Metal, { base: string; deep: string }> = {
  gold: { base: '#f3c766', deep: '#d79b34' }, silver: { base: '#dfe3e8', deep: '#aeb4bd' }, bronze: { base: '#d99a6c', deep: '#a9633a' }, graphite: { base: '#80868f', deep: '#4a4f57' },
};
const FONT = '"Manrope Variable", Manrope, system-ui, sans-serif';

/** Draws the same strokes on the colours, the height and the enamel mask. Height runs from 0 (deep) to 1 (raised). */
class Layers {
  readonly colour = canvas();
  private readonly height = canvas();
  private readonly enamel = canvas();
  readonly c = this.colour.getContext('2d')!;
  private readonly h = this.height.getContext('2d', { willReadFrequently: true })!;
  private readonly e = this.enamel.getContext('2d', { willReadFrequently: true })!;

  private all(draw: (ctx: CanvasRenderingContext2D) => void) { for (const ctx of [this.c, this.h, this.e]) draw(ctx); }
  save() { this.all((x) => x.save()); }
  restore() { this.all((x) => x.restore()); }
  transform(dx: number, dy: number, turn = 0, size = 1) { this.all((x) => { x.translate(dx, dy); x.rotate(turn); x.scale(size, size); }); }
  clip(path: Path2D) { this.all((x) => x.clip(path)); }

  fill(path: Path2D, colour: string, height: number, enamel = false) {
    this.paint(colour, height, enamel);
    this.all((x) => x.fill(path));
  }
  stroke(path: Path2D, width: number, colour: string, height: number, enamel = false) {
    this.paint(colour, height, enamel);
    this.all((x) => { x.lineWidth = width; x.lineJoin = 'round'; x.lineCap = 'round'; x.stroke(path); });
  }
  text(words: string, x0: number, y0: number, size: number, colour: string, height: number, { weight = 800, fit = Infinity, spacing = 0 } = {}) {
    this.paint(colour, height, false);
    this.all((x) => {
      x.textAlign = 'center'; x.textBaseline = 'middle';
      x.font = `${weight} ${size}px ${FONT}`;
      if ('letterSpacing' in x) x.letterSpacing = `${spacing}px`;
      const wide = x.measureText(words).width;
      if (wide > fit) x.font = `${weight} ${size * (fit / wide)}px ${FONT}`;
      x.fillText(words, x0 + spacing / 2, y0);
    });
  }
  /** Words along a circle, read from outside at the top or along the bottom. */
  arc(words: string, radius: number, middle: number, size: number, spacing: number, colour: string, height: number, bottom = false) {
    this.paint(colour, height, false);
    this.all((x) => {
      x.save(); x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = `800 ${size}px ${FONT}`;
      if ('letterSpacing' in x) x.letterSpacing = '0px';
      const widths = [...words].map((l) => x.measureText(l).width + spacing);
      const total = widths.reduce((a, b) => a + b, 0);
      let at = -total / 2;
      [...words].forEach((letter, i) => {
        const angle = (at + widths[i]! / 2) / radius;
        x.save(); x.translate(ART / 2, ART / 2); x.rotate(middle + (bottom ? -angle : angle)); x.translate(0, bottom ? radius : -radius); x.fillText(letter, 0, 0); x.restore();
        at += widths[i]!;
      });
      x.restore();
    });
  }
  private paint(colour: string, height: number, enamel: boolean) {
    const grey = Math.round(height * 255);
    this.c.fillStyle = this.c.strokeStyle = colour;
    this.h.fillStyle = this.h.strokeStyle = `rgb(${grey},${grey},${grey})`;
    this.e.fillStyle = this.e.strokeStyle = enamel ? '#fff' : '#000';
  }

  /** Slopes (red, green), enamel (blue) and shade in the hollows (alpha), one byte each. */
  relief(): Uint8Array {
    const raw = this.h.getImageData(0, 0, ART, ART).data;
    const mask = this.e.getImageData(0, 0, ART, ART).data;
    const height = new Float32Array(ART * ART);
    for (let i = 0; i < height.length; i += 1) height[i] = raw[i * 4]! / 255;
    const near = soften(height, 2);
    const wide = soften(height, 14);
    const out = new Uint8Array(ART * ART * 4);
    for (let y = 0; y < ART; y += 1) {
      for (let x = 0; x < ART; x += 1) {
        const i = y * ART + x;
        const dx = near[y * ART + Math.min(ART - 1, x + 1)]! - near[y * ART + Math.max(0, x - 1)]!;
        const dy = near[Math.min(ART - 1, y + 1) * ART + x]! - near[Math.max(0, y - 1) * ART + x]!;
        out[i * 4] = byte(0.5 - dx * 2.2);
        out[i * 4 + 1] = byte(0.5 + dy * 2.2);
        out[i * 4 + 2] = mask[i * 4]!;
        out[i * 4 + 3] = byte(1 - Math.max(0, wide[i]! - near[i]!) * 1.6);
      }
    }
    return out;
  }
}

const byte = (n: number) => Math.max(0, Math.min(255, Math.round(n * 255)));
function canvas(): HTMLCanvasElement {
  const made = document.createElement('canvas');
  made.width = made.height = ART;
  return made;
}
/** Three passes of a running average, close to a Gaussian. (Safari has no canvas blur before 18.) */
function soften(from: Float32Array, radius: number): Float32Array {
  const a = from.slice();
  const b = new Float32Array(from.length);
  const across = (src: Float32Array, to: Float32Array, step: number, line: number) => {
    const span = radius * 2 + 1;
    for (let l = 0; l < ART; l += 1) {
      const start = l * line;
      let sum = src[start]! * radius;
      for (let k = 0; k <= radius; k += 1) sum += src[start + k * step]!;
      for (let k = 0; k < ART; k += 1) {
        to[start + k * step] = sum / span;
        sum += src[start + Math.min(ART - 1, k + radius + 1) * step]! - src[start + Math.max(0, k - radius) * step]!;
      }
    }
  };
  for (let pass = 0; pass < 3; pass += 1) { across(a, b, 1, ART); across(b, a, ART, 1); }
  return a;
}

const C = ART / 2;
const R = C;
function outline(design: MedalDesign, size: number): Path2D {
  const path = new Path2D();
  for (let i = 0; i <= 360; i += 1) {
    const a = (i / 360) * 2 * Math.PI;
    const r = R * size * edge(design.shape, a);
    path.lineTo(C + r * Math.cos(a), C - r * Math.sin(a));
  }
  path.closePath();
  return path;
}
const circle = (r: number, x = C, y = C) => { const p = new Path2D(); p.arc(x, y, r, 0, 2 * Math.PI); return p; };
const path = (d: string) => new Path2D(d);

function blank(design: MedalDesign): { l: Layers; m: { base: string; deep: string } } {
  const l = new Layers();
  const m = METALS[design.metal];
  const all = new Path2D(); all.rect(0, 0, ART, ART);
  l.fill(all, m.base, 1);
  l.fill(outline(design, 0.93), m.deep, 0.35);
  return { l, m };
}

export function front(design: MedalDesign): Side {
  const { l, m } = blank(design);
  const plain = design.shape === 'star' || design.shape === 'square';   // no room for words round the edge
  const inner = plain ? 0.6 : design.shape === 'round' ? 0.7 : 0.69;
  // The words sit between the rim and an enamel middle.
  if (!plain) {
    l.arc('WE MOVE TOMORROW', R * 0.805, 0, 46, 13, m.base, 0.85);
    l.arc(design.caption, R * 0.805, 0, 46, 16, m.base, 0.85, true);
    for (const a of [-1, 1]) l.fill(circle(8, C + a * R * 0.805, C + 18), m.base, 0.85);
  }
  const field = circle(R * inner);
  l.fill(circle(R * (inner + 0.028)), m.base, 0.95);
  l.fill(field, design.enamel, 0.45, true);
  l.save(); l.clip(field);
  rays(l, design, m.base, inner);
  l.restore();
  emblem(l, design, m);
  return { colour: l.colour, relief: l.relief() };
}

/** Fine lines from the middle, like the engraving on a watch dial. They rise from the horizon for a season. */
function rays(l: Layers, design: MedalDesign, colour: string, inner: number) {
  const y = design.emblem === 'sunrise' ? C + R * 0.16 : C;
  const count = design.emblem === 'sunrise' ? 36 : 72;
  const lines = new Path2D();
  for (let i = 0; i < count; i += 1) {
    const a = (i / count) * 2 * Math.PI;
    lines.moveTo(C + R * 0.3 * Math.cos(a), y + R * 0.3 * Math.sin(a));
    lines.lineTo(C + R * 1.2 * Math.cos(a), y + R * 1.2 * Math.sin(a));
  }
  l.stroke(lines, design.emblem === 'sunrise' ? 9 : 3, colour, 0.55);
  l.stroke(circle(R * (inner - 0.035)), 4, colour, 0.6);
}

function emblem(l: Layers, design: MedalDesign, m: { base: string; deep: string }) {
  const { emblem: kind, figure, enamel } = design;
  if (kind === 'belt') {
    l.save(); l.transform(C, C - 54, 0, 1.18);
    const tail = (flip: number) => path(`M${flip * 6} 14 C${flip * 24} 60 ${flip * 46} 96 ${flip * 88} 138 L${flip * 50} 168 C${flip * 18} 122 ${flip * -8} 78 ${flip * -24} 26 Z`);
    for (const flip of [-1, 1]) { l.stroke(tail(flip), 13, m.base, 1); l.fill(tail(flip), enamel, 0.8, true); }
    const band = path('M-206 -30 C-120 -48 120 -48 206 -30 L206 26 C120 10 -120 10 -206 26 Z');
    l.stroke(band, 13, m.base, 1); l.fill(band, enamel, 0.8, true);
    l.stroke(path('M-200 -2 C-120 -20 -70 -19 -46 -18 M46 -18 C70 -19 120 -20 200 -2'), 5, m.base, 0.95);
    const knot = path('M-44 -50 C-14 -62 22 -60 44 -44 C56 -18 54 14 38 34 C10 46 -22 44 -44 30 C-56 6 -56 -26 -44 -50 Z');
    l.stroke(knot, 14, m.base, 1); l.fill(knot, enamel, 0.95, true);
    l.restore();
    if (figure) l.text(figure, C, C + 172, 74, m.base, 1, { fit: R * 0.8 });
  } else if (kind === 'number') {
    l.fill(circle(R * 0.43), enamel, 0.45, true);
    l.text(figure, C, C + 8, 300, m.base, 1, { fit: R * 1.02 });
  } else if (kind === 'sunrise') {
    const sun = new Path2D(); sun.arc(C, C + R * 0.16, R * 0.3, Math.PI, 0); sun.closePath();
    l.fill(sun, m.base, 1);
    l.stroke(path(`M${C - R * 0.56} ${C + R * 0.16} H${C + R * 0.56} M${C - R * 0.44} ${C + R * 0.29} H${C + R * 0.44} M${C - R * 0.28} ${C + R * 0.42} H${C + R * 0.28}`), 17, m.base, 0.95);
  } else if (kind === 'book' || kind === 'quran') {
    l.fill(circle(R * 0.4), enamel, 0.45, true);
    l.save(); l.transform(C, C - (kind === 'quran' ? 34 : 6), 0, 1.15);
    for (const flip of [-1, 1]) {
      l.fill(path(`M0 -70 C${flip * 34} -100 ${flip * 92} -104 ${flip * 142} -88 L${flip * 142} 54 C${flip * 92} 40 ${flip * 34} 44 0 74 Z`), m.base, 1);
      l.stroke(path([-52, -22, 8].map((y) => `M${flip * 30} ${y - 12} C${flip * 58} ${y - 26} ${flip * 90} ${y - 28} ${flip * 116} ${y - 22}`).join(' ')), 8, m.deep, 0.7);
    }
    l.stroke(path('M0 -66 V72'), 8, m.deep, 0.6);
    // The stand a Qur'an rests on.
    if (kind === 'quran') l.stroke(path('M-92 74 L70 150 M92 74 L-70 150'), 20, m.base, 0.95);
    l.restore();
  } else {
    l.save(); l.transform(C, C + 8, 0, 1.2);
    l.stroke(path('M0 150 C-6 70 6 -10 0 -130'), 13, m.base, 1);
    for (let i = 0; i < 5; i += 1) {
      for (const flip of [-1, 1]) {
        l.save(); l.transform(0, 104 - i * 50, flip * (0.95 - i * 0.06), 1 - i * 0.09);
        l.fill(path('M0 0 C-30 -34 -26 -84 0 -112 C26 -84 30 -34 0 0 Z'), m.base, 0.95);
        l.stroke(path('M0 -14 V-84'), 5, m.deep, 0.7);
        l.restore();
      }
    }
    l.restore();
  }
}

/** The back: what it's for, whose and when, engraved. */
export function back(design: MedalDesign, words: { title: string; name: string; day: string; code: string }): Side {
  const { l, m } = blank(design);
  const size = { star: 0.62, square: 0.64, hexagon: 0.78, flower: 0.78, scallop: 0.82, round: 0.84 }[design.shape];
  l.stroke(circle(R * size), 6, m.base, 0.7);
  const cut = 0.05;
  const ink = METALS[design.metal].deep;
  const fit = R * size * 1.62;
  l.text(words.title, C, C - 104, 84, ink, cut, { fit });
  l.stroke(path(`M${C - 60} ${C - 42} H${C + 60}`), 5, ink, cut);
  l.text(words.name, C, C + 20, 70, ink, cut, { weight: 700, fit: fit * 0.96 });
  l.text(words.day, C, C + 100, 50, ink, cut, { weight: 700, fit: fit * 0.86 });
  l.text(words.code, C, C + 168, 38, ink, cut, { weight: 700, fit: fit * 0.66, spacing: 3 });
  return { colour: l.colour, relief: l.relief() };
}
