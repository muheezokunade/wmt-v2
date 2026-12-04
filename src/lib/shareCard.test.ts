import { afterEach, describe, expect, it, vi } from 'vitest';
import { beltCard, perfectDayCard, shareCard, streakCard } from './shareCard';

afterEach(() => vi.restoreAllMocks());
const png = () => Promise.resolve(new Blob(['png'], { type: 'image/png' }));

describe('share cards (G-11)', () => {
  it('words each card plainly', () => {
    expect(perfectDayCard('2027-03-10', 8)).toMatchObject({ label: 'PERFECT DAY', value: '100', unit: '%', line: 'All 8 actions done. Alhamdulillah.', sub: 'Wednesday 10 March' });
    expect(streakCard(30)).toMatchObject({ label: 'STREAK', value: '30', unit: 'days' });
    expect(beltCard('Green', 'Blue', 9000)).toMatchObject({ value: 'Green', line: 'I reached the Green belt.', sub: 'Next: Blue at 9,000 XP' });
    expect(beltCard('Black').sub).toBe('The highest belt there is.');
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
