import { afterEach, describe, expect, it, vi } from 'vitest';
import { CARD_COLOURS, beltCard, monthCard, perfectDayCard, shareCard, streakCard, wrappedCard } from './shareCard';

afterEach(() => vi.restoreAllMocks());
const png = () => Promise.resolve(new Blob(['png'], { type: 'image/png' }));

describe('share cards (G-11)', () => {
  it('words each card plainly', () => {
    expect(perfectDayCard('2027-03-10', 8)).toMatchObject({ label: 'PERFECT DAY', value: '100', unit: '%', line: 'All 8 actions done. Alhamdulillah.', sub: 'Wednesday 10 March' });
    expect(streakCard(30)).toMatchObject({ label: 'STREAK', value: '30', unit: 'days' });
    expect(beltCard('Green', 'Blue', 9000)).toMatchObject({ value: 'Green', line: 'I reached the Green belt.', sub: 'Next: Blue at 9,000 XP' });
    expect(beltCard('Black').sub).toBe('The highest belt there is.');
  });

  it('draws every card on ivory #f8f4ea: no card brings its own colours, so the belt is no longer pale gold', () => {
    expect(CARD_COLOURS.ivory).toBe('#f8f4ea');
    for (const card of [perfectDayCard('2027-03-10', 8), streakCard(30), beltCard('Black'), beltCard('Green', 'Blue', 9000), monthCard('March', 22, 28, 4, 3, 4), wrappedCard(2027, 280, 330, 41, 64)]) {
      expect(card.tint).toBeUndefined();
      expect(card.accent).toBeUndefined();
    }
  });

  it('keeps every text colour at WCAG AA (4.5:1) or better on ivory', () => {
    const lum = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const ratio = (a: string, b: string) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
    for (const text of [CARD_COLOURS.label, CARD_COLOURS.ink, CARD_COLOURS.soft]) expect(ratio(text, CARD_COLOURS.ivory)).toBeGreaterThanOrEqual(4.5);
  });

  it('opens the share sheet with the image where the phone can share files (WhatsApp status)', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { share, canShare: () => true });
    expect(await shareCard(streakCard(7), png)).toBe('shared');
    expect((share.mock.calls[0]![0] as { files: File[] }).files[0]!.name).toBe('wmt-card.png');
  });

  it('closing the sheet is not an error', async () => {
    Object.assign(navigator, { share: vi.fn().mockRejectedValue(new DOMException('closed', 'AbortError')), canShare: () => true });
    expect(await shareCard(streakCard(7), png)).toBe('cancelled');
  });

  it('saves the image where sharing files isn\'t possible (a computer)', async () => {
    Object.assign(navigator, { share: undefined, canShare: undefined });
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:card'), revokeObjectURL: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    expect(await shareCard(streakCard(7), png)).toBe('saved');
    expect(click).toHaveBeenCalled();
  });
});
