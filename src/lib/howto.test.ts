// HOWTO-VIDEOS (#27, Reviewer 19 Dec): the catalogue matches the files in public/howto/ and its README, and the
// videos stay out of the service worker's precache.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HOWTOS, HOWTO_SECTIONS, REPLACED, howTo, howToFiles, howTosFor, lengthInWords, lengthLabel } from './howto';

const root = process.cwd();
const readme = readFileSync(join(root, 'public/howto/README.md'), 'utf8');

describe('HOWTO-VIDEOS catalogue', () => {
  it('has the 31 guide films and the two admin videos, each with its video, poster and subtitles on disk', () => {
    expect(HOWTOS).toHaveLength(33);
    expect(new Set(HOWTOS.map((h) => h.id)).size).toBe(33);
    for (const h of HOWTOS) {
      for (const path of Object.values(howToFiles(h.id))) expect(existsSync(join(root, 'public', path)), path).toBe(true);
      expect(readFileSync(join(root, 'public', howToFiles(h.id).subtitles), 'utf8').startsWith('WEBVTT')).toBe(true);
    }
  });

  it('has nothing else in public/howto/, and no file too big for the host or for a phone on data', () => {
    const wanted = [...HOWTOS.map((h) => h.id), '43-when-you-have-no-network' as const].flatMap((id) => Object.values(howToFiles(id)).map((p) => p.replace('/howto/', '')));
    expect(readdirSync(join(root, 'public/howto')).filter((f) => f !== 'README.md').sort()).toEqual(wanted.sort());
    // About 90 KB for each second: a film of 40 seconds stays under 4 MB.
    for (const h of HOWTOS) expect(statSync(join(root, 'public', howToFiles(h.id).video)).size, h.id).toBeLessThan(h.seconds * 90_000);
  });

  it('puts every member film under a heading, and no admin video', () => {
    for (const h of HOWTOS) expect(h.section === null, h.id).toBe(h.admins);
    expect([...new Set(HOWTOS.flatMap((h) => h.section ?? []))]).toEqual([...HOWTO_SECTIONS]);
  });

  it('NEW-GUIDE: leaves out films of what members can’t use yet, and the two that show ayat', () => {
    const chapters = HOWTOS.filter((h) => !h.admins).map((h) => Number(h.id.slice(0, 2)));
    for (const off of [9, 12, 15, 26, 27, 28, 29, 30, 31, 32, 33, 41, 43]) expect(chapters).not.toContain(off);
    expect(howTo('43-when-you-have-no-network')).toBeNull(); // An old link opens the list.
  });

  it('NEW-GUIDE: the first videos’ links and files go to the film that took their place', () => {
    const redirects = readFileSync(join(root, 'public/_redirects'), 'utf8');
    for (const [old, now] of Object.entries(REPLACED)) {
      expect(howTo(old)?.id).toBe(now);
      for (const ext of ['mp4', 'jpg', 'vtt']) expect(redirects).toContain(`/howto/${old}.${ext}  /howto/${now}.${ext}  302`);
    }
    // The app's own catch-all comes last, or it would answer first.
    expect(redirects.trim().split('\n').at(-1)).toMatch(/^\/\* +\/index\.html +200$/);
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
    expect(howTosFor(false)).toHaveLength(31);
    expect(howTosFor(true)).toHaveLength(33);
  });

  it('writes lengths the way people say them', () => {
    expect(lengthLabel(52.3)).toBe('52s');
    expect(lengthLabel(47.7)).toBe('48s');
    expect(lengthLabel(65)).toBe('1m 5s');
    expect(lengthInWords(52.3)).toBe('52 sec');
    expect(lengthInWords(148)).toBe('2 min 28 sec');
    expect(lengthInWords(120)).toBe('2 min');
    expect(howTo('nope')).toBeNull();
    expect(howTo('constructor')).toBeNull();
  });

  it('keeps the videos, posters and subtitles out of the service worker precache', () => {
    const config = readFileSync(join(root, 'vite.config.ts'), 'utf8');
    const globs = config.match(/globPatterns:\s*\[([^\]]*)\]/)?.[1] ?? '';
    expect(globs).not.toBe('');
    for (const ext of ['mp4', 'jpg', 'jpeg', 'vtt', 'webm']) expect(globs).not.toMatch(new RegExp(`\\b${ext}\\b`));
    expect(globs).not.toMatch(/howto/);
  });
});
