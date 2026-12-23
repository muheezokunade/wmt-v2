import { describe, expect, it } from 'vitest';
import { EDGES, SAMPLES } from '../routes/dev/shareCardSamples';
import { STATUS, type Ctx, type Sky } from './cardCanvas';
import { stylesFor } from './cardStyles';
import { drawSkyWords, onArc, SKY_FOOT } from './drawSkyCard';

/** Writes down where the words go. Letters are about as wide as Manrope's. */
function pen() {
  const words: { text: string; px: number; left: number; right: number; y: number }[] = [];
  const state: Record<string, unknown> = { font: '10px x', textAlign: 'left' };
  const px = () => Number(/([\d.]+)px/.exec(String(state.font))![1]);
  const measureText = (text: string) => ({ width: text.replace(/\p{M}/gu, '').length * px() * 0.55 });
  const ctx = new Proxy(state, {
    get: (_, key) => {
      if (key === 'measureText') return measureText;
      if (key === 'fillText') return (text: string, x: number, y: number) => {
        const left = state.textAlign === 'center' ? x - measureText(text).width / 2 : x;
        words.push({ text, px: px(), left, right: left + measureText(text).width, y });
      };
      return key in state ? state[key as string] : () => undefined;
    },
    set: (_, key, value) => { state[key as string] = value; return true; },
  }) as unknown as Ctx;
  return { ctx, words };
}

describe('share cards with no photo (CARD-NO-PHOTO, A: Sky)', () => {
  it('offers the same three skies on every card', () => {
    for (const { card } of SAMPLES) expect(stylesFor(card).map((x) => x.name)).toEqual(['Sunrise', 'Day', 'Dusk']);
  });
  it.each([...SAMPLES, ...EDGES].map((x) => [x.id, x.card] as const))('%s: every word is 30 px or more, on the card, between the name and the skyline', (_, card) => {
    for (const sky of ['sunrise', 'day', 'dusk'] as Sky[]) {
      const { ctx, words } = pen();
      drawSkyWords(ctx, card, sky);
      expect(words.length).toBeGreaterThan(3);
      for (const w of words) {
        expect(w.px, w.text).toBeGreaterThanOrEqual(30);
        expect(w.left, w.text).toBeGreaterThanOrEqual(30);
        expect(w.right, w.text).toBeLessThanOrEqual(1050);
        expect(w.y - w.px * 0.75, w.text).toBeGreaterThan(STATUS.top + 145);
        expect(w.y, w.text).toBeLessThanOrEqual(SKY_FOOT);
      }
    }
  });
  it('says a finished goal’s figure once', () => {
    const { ctx, words } = pen();
    drawSkyWords(ctx, SAMPLES.find((x) => x.id === '12-goal-achieved')!.card, 'day');
    expect(words.map((w) => w.text)).not.toContain('/60');
  });
  it('spreads a week from foot to foot, and keeps one thing at the top', () => {
    const week = onArc(7, 380, 880);
    expect(week[0]!.angle).toBeCloseTo(190);
    expect(week[6]!.angle).toBeCloseTo(-10);
    expect(onArc(1, 380, 880)[0]).toMatchObject({ y: 500, angle: 90 });
  });
});
