// HOWTO-VIDEOS (#27, Reviewer 19 Dec): the catalogue matches the files in public/howto/ and its README, and the
// videos stay out of the service worker's precache.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HOWTOS, howTo, howToFiles, howTosFor, lengthLabel } from './howto';

const root = process.cwd();
const readme = readFileSync(join(root, 'public/howto/README.md'), 'utf8');

describe('HOWTO-VIDEOS catalogue', () => {
  it('has the eight videos, each with its video, poster and subtitles on disk', () => {
    expect(HOWTOS.map((h) => h.id)).toEqual([
      '01-signing-in', '02-today', '03-goals', '04-missed-a-day', '05-i-slept-off', '06-buddy-family', '07-admin-daily-round', '08-admin-members',
    ]);
    for (const h of HOWTOS) {
      for (const path of Object.values(howToFiles(h.id))) expect(existsSync(join(root, 'public', path)), path).toBe(true);
      expect(readFileSync(join(root, 'public', howToFiles(h.id).subtitles), 'utf8').startsWith('WEBVTT')).toBe(true);
    }
  });

  it('agrees with the README on every title, length and audience', () => {
    for (const h of HOWTOS) {
      const row = readme.split('\n').find((l) => l.startsWith(`| ${h.id} |`));
      expect(row, h.id).toBeTruthy();
      const [, , title, seconds, audience] = row!.split('|').map((c) => c.trim());
      expect(title).toBe(h.title);
      expect(Number(seconds)).toBe(h.seconds);
      expect(audience).toBe(h.admins ? 'admins' : 'everyone');
    }
  });

  it('shows the admin videos to owners and admins only', () => {
    expect(howTosFor(false).map((h) => h.id)).not.toContain('07-admin-daily-round');
    expect(howTosFor(false).map((h) => h.id)).not.toContain('08-admin-members');
    expect(howTosFor(false)).toHaveLength(6);
    expect(howTosFor(true)).toHaveLength(8);
  });

  it('writes lengths the way people say them', () => {
    expect(lengthLabel(52.3)).toBe('52s');
    expect(lengthLabel(47.7)).toBe('48s');
    expect(lengthLabel(65)).toBe('1m 5s');
    expect(howTo('nope')).toBeNull();
  });

  it('keeps the videos, posters and subtitles out of the service worker precache', () => {
    const config = readFileSync(join(root, 'vite.config.ts'), 'utf8');
    const globs = config.match(/globPatterns:\s*\[([^\]]*)\]/)?.[1] ?? '';
    expect(globs).not.toBe('');
    for (const ext of ['mp4', 'jpg', 'jpeg', 'vtt', 'webm']) expect(globs).not.toMatch(new RegExp(`\\b${ext}\\b`));
    expect(globs).not.toMatch(/howto/);
  });
});
