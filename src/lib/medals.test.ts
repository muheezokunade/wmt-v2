import { describe, expect, it } from 'vitest';
import { edge } from '../components/medal/shape';
import type { Certificate } from './certificates';
import { medalCase, type MedalShape } from './medals';

const of = (id: string, kind: Certificate['kind'], title: string, over: Partial<Certificate> = {}): Certificate =>
  ({ id, kind, title, detail: null, code: 'WMT-ABCD-23', issued_at: '2026-11-30T09:00:00Z', revoked_at: null, ...over });

describe('G-18: the medal case', () => {
  it('has nothing earned without a certificate, and every belt and streak ahead, nearest first', () => {
    const { earned, ahead } = medalCase([]);
    expect(earned).toEqual([]);
    expect(ahead.map((m) => m.title)).toEqual(['Yellow belt', 'Green belt', 'Blue belt', 'Brown belt', 'Black belt', '30 days in a row', '100 days in a row', '365 days in a row']);
    expect(ahead[0]!.how).toBe('Reach 1,000 XP');
  });

  it('gives one for each certificate, newest first, and takes it off what’s ahead', () => {
    const { earned, ahead } = medalCase([of('a', 'belt', 'Yellow belt'), of('b', 'streak', '100 days in a row', { issued_at: '2026-12-01T09:00:00Z' }), of('c', 'season', 'Ramadan season', { issued_at: '2026-10-01T09:00:00Z' })]);
    expect(earned.map((m) => m.id)).toEqual(['b', 'a', 'c']);
    expect(earned.map((m) => m.design.figure)).toEqual(['100', '1,000', '']);
    expect(ahead.map((m) => m.title)).not.toEqual(expect.arrayContaining(['Yellow belt']));
    expect(ahead.map((m) => m.title)).not.toEqual(expect.arrayContaining(['100 days in a row']));
    expect(ahead).toHaveLength(6);
  });

  it('a withdrawn certificate is no medal: it’s ahead of her again', () => {
    const { earned, ahead } = medalCase([of('a', 'belt', 'Green belt', { revoked_at: '2026-12-02T09:00:00Z' })]);
    expect(earned).toEqual([]);
    expect(ahead.map((m) => m.title)).toContain('Green belt');
  });

  it('has a design for every kind, and for a belt or streak it doesn’t know', () => {
    for (const kind of ['belt', 'streak', 'season', 'course', 'quran', 'service'] as const) {
      expect(medalCase([of('x', kind, 'Something new, 45')]).earned[0]!.design).toMatchObject({ shape: expect.any(String), enamel: expect.stringMatching(/^#[0-9a-f]{6}$/) });
    }
  });
});

it.each<MedalShape>(['round', 'hexagon', 'star', 'scallop', 'square', 'flower'])('G-18: the %s edge is closed and never leaves its frame', (shape) => {
  const radii = Array.from({ length: 720 }, (_, i) => edge(shape, (i / 720) * 2 * Math.PI));
  expect(Math.max(...radii)).toBeLessThanOrEqual(1.0001);
  expect(Math.min(...radii)).toBeGreaterThan(0.65);
  expect(edge(shape, 0)).toBeCloseTo(edge(shape, 2 * Math.PI), 5);
});
