import { describe, expect, it } from 'vitest';
import { CERT_HEIGHT, CERT_WIDTH, certificateFileName, certificateText, drawCertificateText, tintRibbon, type CertCtx } from './certificateImage';

// A stand-in for the canvas: records what is written where (jsdom has no canvas).
function fakeCtx(ascent?: (font: string) => number) {
  const texts: Array<{ text: string; x: number; y: number; font: string; baseline: CanvasTextBaseline }> = [];
  const lines: number[][] = [];
  let from: number[] = [];
  const ctx: CertCtx = {
    font: '', fillStyle: '', strokeStyle: '', lineWidth: 1, textBaseline: 'alphabetic', textAlign: 'left',
    fillText: (text: string, x: number, y: number) => void texts.push({ text, x, y, font: ctx.font, baseline: ctx.textBaseline }),
    measureText: (text: string) => ({ width: text.length * 10, fontBoundingBoxAscent: ascent?.(ctx.font) }) as TextMetrics,
    beginPath: () => undefined,
    moveTo: (x: number, y: number) => void (from = [x, y]),
    lineTo: (x: number, y: number) => void lines.push([...from, x, y]),
    stroke: () => undefined,
  };
  return { ctx, texts, lines, written: () => texts.map((t) => t.text).join('') };
}

const px = (font: string) => Number(/(\d+)px/.exec(font)?.[1] ?? 0);

const YELLOW = { kind: 'belt' as const, title: 'Yellow belt', code: 'WMT-HLWB-4B', issued_at: '2026-06-30T10:00:00Z' };

describe('CERT-PDF: the certificate as a picture', () => {
  it('CERT-PDF: is the size of Muheez\'s background (1491 x 1055)', () => {
    expect([CERT_WIDTH, CERT_HEIGHT]).toEqual([1491, 1055]);
  });

  it('CERT-PDF: a belt certificate says the belt, the name, the date and the code, in the Reviewer\'s words', () => {
    const t = certificateText(YELLOW, 'Muheez');
    expect(t).toMatchObject({
      eyebrow: 'CERTIFICATE OF ACHIEVEMENT', title: 'Yellow Belt', name: 'Muheez', date: '30 June 2026', code: 'WMT-HLWB-4B',
      verify: 'app.wemovetomorrow.com/verify', ribbon: 'yellow',
      citation: ['has reached the Yellow Belt in We Move Tomorrow,', 'showing up day after day with discipline and intention.'],
    });
    expect(certificateText({ ...YELLOW, title: 'Black belt' }, 'Muheez').ribbon).toBe('black');
  });

  it('CERT-PDF: a milestone uses the same template with its own title and citation', () => {
    const streak = certificateText({ ...YELLOW, kind: 'streak', title: '30 days in a row' }, 'Aisha');
    expect([streak.title, streak.citation[0], streak.ribbon]).toEqual(['30-Day Streak', 'has kept a 30-day streak in We Move Tomorrow,', null]);
    const quran = certificateText({ ...YELLOW, kind: 'quran', title: 'Khatm of the Qur’an' }, null);
    expect([quran.title, quran.name, quran.citation[0]]).toEqual(['Khatm of the Qur’an', 'Member', 'has earned the Khatm of the Qur’an in We Move Tomorrow,']);
  });

  it('CERT-PDF: draws every line, centred at x = 745, with the name in script and the code at the right of the seal', () => {
    const { ctx, texts, lines, written } = fakeCtx();
    drawCertificateText(ctx, certificateText(YELLOW, 'Muheez'));
    const whole = written();
    for (const part of ['Yellow Belt', 'This is to certify that', 'Muheez', 'has reached the Yellow Belt', 'discipline and intention.', '30 June 2026',
      'WMT-HLWB-4B', 'app.wemovetomorrow.com/verify']) expect(whole).toContain(part);
    expect(whole).toContain('CERTIFICATE OF ACHIEVEMENT');
    expect(texts.filter((t) => t.y === 218 && t.text.length === 1)).toHaveLength('CERTIFICATE OF ACHIEVEMENT'.length); // letter by letter, spaced out
    const name = texts.find((t) => t.text === 'Muheez');
    expect(name?.font).toContain('WMT Cert Script');
    expect(name ? name.x + 'Muheez'.length * 5 : 0).toBe(745);
    const code = texts.find((t) => t.text === 'WMT-HLWB-4B');
    expect(code ? code.x + 'WMT-HLWB-4B'.length * 5 : 0).toBe(1080);
    expect(lines).toContainEqual([520, 535, 970, 535]); // the gold line under the name
  });

  it('CERT-PDF: tints only the ribbon\'s dark satin, not the rest of the paper', () => {
    const width = 900;
    const data = new Uint8ClampedArray(width * 1010 * 4).fill(20);
    const paper = (960 * width + 700) * 4; // below the ribbon's box
    data[paper] = 20; data[paper + 1] = 20; data[paper + 2] = 20;
    tintRibbon(data, width, [205, 150, 28]);
    const ribbon = (950 * width + 700) * 4;
    expect(data[ribbon]).toBeGreaterThan(data[ribbon + 2] ?? 0); // gold, not black
    const outside = (850 * width + 700) * 4; // above the box
    expect([data[outside], data[outside + 1], data[outside + 2]]).toEqual([20, 20, 20]);
  });

  it('CERT-PDF: the file is named for its code', () => {
    expect(certificateFileName('WMT-HLWB-4B')).toBe('WMT certificate WMT-HLWB-4B.png');
  });
});

describe('CERT-PDF: lines sit where the Reviewer\'s layout puts them', () => {
  it('CERT-PDF: each line\'s ascender top is at its y (as PIL draws), so the name stays below "This is to certify that"', () => {
    // Great Vibes-like metrics: an ascent of 0.92 em. Cormorant: 0.92 em too.
    const { ctx, texts } = fakeCtx((font) => px(font) * 0.92);
    drawCertificateText(ctx, certificateText(YELLOW, 'Muheez'));
    const at = (text: string) => texts.find((t) => t.text === text);
    expect(at('Muheez')).toMatchObject({ y: 405 + 112 * 0.92, baseline: 'alphabetic' });
    expect(at('This is to certify that')).toMatchObject({ y: 372 + 32 * 0.92, baseline: 'alphabetic' });
    expect(at('Yellow Belt')).toMatchObject({ y: 258 + 84 * 0.92, baseline: 'alphabetic' });
  });

  it('CERT-PDF: a browser that gives no ascent falls back to the top of the line', () => {
    const { ctx, texts } = fakeCtx();
    drawCertificateText(ctx, certificateText(YELLOW, 'Muheez'));
    expect(texts.find((t) => t.text === 'Muheez')).toMatchObject({ y: 405, baseline: 'top' });
  });
});
