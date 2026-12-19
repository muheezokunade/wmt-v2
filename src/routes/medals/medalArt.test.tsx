// MEDAL-ART (#27, Reviewer 19 Dec 08:20): Muheez's medal pictures in the case and on a medal's page.
import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { certificatesKey, type Certificate } from '../../lib/certificates';
import { artFor } from '../../lib/medalArt';
import { medalCase } from '../../lib/medals';
import { profileKey } from '../../lib/you';
import { TEST_USER, renderApp } from '../../test/renderApp';

vi.mock('../../lib/medals', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../lib/medals')>()), medalsEnabled: true }));
vi.mock('../../lib/certificateImage', () => ({ loadCertificateFonts: () => Promise.resolve() }));

const cert = (id: string, kind: Certificate['kind'], title: string): Certificate =>
  ({ id, kind, title, detail: null, code: `WMT-${id}`, issued_at: '2026-12-01T09:00:00Z', revoked_at: null });
const MINE = [cert('c1', 'belt', 'Yellow belt'), cert('c2', 'streak', '30 days in a row'), cert('c3', 'course', 'Sample course')];

function open(path: string) {
  const view = renderApp(path);
  view.queryClient.setQueryData(certificatesKey(TEST_USER.id), MINE);
  view.queryClient.setQueryData(profileKey(TEST_USER.id), { id: TEST_USER.id, first_name: 'Halimah', gender: 'sister', time_zone: 'Africa/Lagos' });
  return view;
}

describe('MEDAL-ART: the medal pictures', () => {
  it('MEDAL-ART: each belt, streak metal and the season has a picture; courses keep their drawing', () => {
    const { earned, ahead } = medalCase([...MINE, cert('c4', 'season', 'Sample season'), cert('c5', 'streak', '365 days in a row')]);
    const all = [...earned, ...ahead];
    const file = (title: string) => artFor(all.find((m) => m.title === title)!)?.file ?? null;
    expect(['Yellow belt', 'Green belt', 'Blue belt', 'Brown belt', 'Black belt'].map(file))
      .toEqual(['belt-yellow', 'belt-green', 'belt-blue', 'belt-brown', 'belt-black']);
    expect([file('30 days in a row'), file('100 days in a row'), file('365 days in a row')])
      .toEqual(['streak-bronze-blank', 'streak-silver-blank', 'streak-gold-blank']);
    expect([file('Sample season'), file('Sample course')]).toEqual(['season', null]);
    expect(artFor(all.find((m) => m.title === '365 days in a row')!)?.number).toBe('365');
  });

  it('MEDAL-ART: the case shows the pictures (WebP, 256 and 768, lazy), the streak number engraved, and the medals ahead in grey', async () => {
    open('/you/medals');
    const yellow = await screen.findByRole('link', { name: /Yellow belt/ });
    const img = within(yellow).getByTestId('medal-art').querySelector('img')!;
    expect(img.getAttribute('src')).toBe('/medals/belt-yellow-256.webp');
    expect(img.getAttribute('srcset')).toBe('/medals/belt-yellow-256.webp 256w, /medals/belt-yellow-768.webp 768w');
    expect(img.getAttribute('loading')).toBe('lazy');
    expect(within(yellow).getByTestId('medal-art').hasAttribute('data-locked')).toBe(false);
    const streak = screen.getByRole('link', { name: /30 days in a row/ });
    expect(within(streak).getByTestId('medal-art').querySelector('img')!.getAttribute('src')).toBe('/medals/streak-bronze-blank-256.webp');
    expect(within(streak).getByTestId('medal-art').querySelector('svg')!.textContent).toBe('30DAYS');
    // A course has no picture yet, so it keeps its drawing.
    expect(within(screen.getByRole('link', { name: /Sample course/ })).queryByTestId('medal-art')).toBeNull();
    // Still ahead: the same pictures, locked (grey at 45%).
    const green = screen.getByText('Green belt').closest('li')!;
    expect(within(green).getByTestId('medal-art').getAttribute('data-locked')).toBe('true');
    expect(within(screen.getByText('365 days in a row').closest('li')!).getByTestId('medal-art').querySelector('svg')!.textContent).toBe('365DAYS');
  });

  it('MEDAL-ART: a medal with a picture shows it large on its own page', async () => {
    open('/you/medals/c1');
    const art = await screen.findByTestId('medal-art');
    expect(art.querySelector('img')!.getAttribute('src')).toBe('/medals/belt-yellow-768.webp');
    expect(screen.queryByTestId('medal-3d')).toBeNull();
    expect(screen.getByRole('link', { name: 'See its certificate' })).toBeTruthy();
  });
});
