import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { isPublicLookRoute, lookChoices, parseLook, resolveLook } from './looks';

const prayers = { fajr: '05:34', maghrib: '18:28', tz: 'Africa/Lagos' };
const time = (clock: string) => new Date('2026-12-16T' + clock + ':00Z');

describe('TH-01 look selection', () => {
  it.each([
    ['04:33', 'dusk'], ['04:34', 'dawn'], ['04:35', 'dawn'],
    ['17:27', 'dawn'], ['17:28', 'dusk'], ['17:29', 'dusk'], ['23:00', 'dusk'],
  ])('uses the member time zone at UTC %s', (utc, look) => {
    expect(resolveLook(true, 'auto', time(utc), prayers)).toBe(look);
  });

  it('uses the member clock, not the server clock', () => {
    expect(resolveLook(true, 'auto', time('17:50'), prayers)).toBe('dusk');
    expect(resolveLook(true, 'auto', time('17:50'), { ...prayers, tz: 'America/New_York' })).toBe('dawn');
  });

  it.each([
    ['04:59', 'dusk'], ['05:00', 'dawn'], ['17:29', 'dawn'], ['17:30', 'dusk'],
  ])('uses the 06:00/18:30 fallback if the times are missing or invalid (%s UTC)', (utc, look) => {
    expect(resolveLook(true, 'auto', time(utc), { tz: 'Africa/Lagos' })).toBe(look);
    expect(resolveLook(true, 'auto', time(utc), { ...prayers, fajr: '25:00' })).toBe(look);
  });

  it('keeps both boundaries when the translated prayer interval crosses midnight', () => {
    const converted = { fajr: '14:34', maghrib: '03:28', tz: 'UTC' };
    expect(resolveLook(true, 'auto', time('00:00'), converted)).toBe('dawn');
    expect(resolveLook(true, 'auto', time('03:28'), converted)).toBe('dusk');
  });

  it('safely handles invalid storage and an invalid zone', () => {
    expect(resolveLook(true, 'trash', time('12:00'), prayers)).toBe('dawn');
    expect(resolveLook(true, 'auto', time('12:00'), { tz: 'not-a-zone' })).toMatch(/^(dawn|dusk)$/);
  });

  it('starts a member who never chose in Auto, and keeps every choice, Plain too', () => {
    expect(parseLook(null)).toBe('auto');
    for (const choice of lookChoices) expect(parseLook(choice)).toBe(choice);
    for (const clock of ['12:00', '23:00']) expect(resolveLook(true, 'plain', time(clock), prayers)).toBe('plain');
  });

  it.each(['auto', 'plain', 'dawn', 'dusk'])('forces Plain with the flag off (%s)', (choice) => {
    expect(resolveLook(false, choice, time('12:00'), prayers)).toBe('plain');
  });

  it.each(['/', '/about', '/privacy', '/join/2027', '/2027', '/dev/website'])('keeps %s out of the theme scope', (route) => {
    expect(isPublicLookRoute(route)).toBe(true);
  });

  it('leaves the same public pages alone before the first paint as after it, so none of them flashes', () => {
    // looks.ts keeps /dev/website in a list of its own, left out of production builds (DEV-PROD).
    const devPublic = /devOnly \? \[('[^\]]*')\]/.exec(readFileSync('src/lib/looks.ts', 'utf8'))?.[1];
    const lists = [readFileSync('index.html', 'utf8'), readFileSync('src/lib/looks.ts', 'utf8')].map((source, i) =>
      [[/\[('\/', '\/about'[^\]]*)\]/.exec(source)?.[1], i ? devPublic : undefined].filter(Boolean).join(', '),
        ...[...source.matchAll(/\/\^[^\n]*?\$\)\//g)].map((m) => m[0]).slice(0, 2)]);
    expect(lists[0]).toHaveLength(3);
    expect(lists[0]).toEqual(lists[1]);
  });

  it.each([
    ['true', 'auto', '/today', '04:33', 'dusk'],
    ['true', 'auto', '/today', '04:34', 'dawn'],
    ['true', 'auto', '/today', '17:28', 'dusk'],
    ['true', 'junk', '/today', '12:00', 'dawn'],
    ['true', null, '/today', '12:00', 'dawn'],
    ['true', null, '/today', '17:28', 'dusk'],
    ['true', null, '/about', '12:00', 'plain'],
    ['true', 'plain', '/today', '12:00', 'plain'],
    ['true', 'plain', '/today', '17:28', 'plain'],
    ['true', 'dawn', '/today', '17:28', 'dawn'],
    ['false', null, '/today', '12:00', 'plain'],
    ['true', 'dusk', '/about', '12:00', 'plain'],
    ['false', 'dusk', '/today', '12:00', 'plain'],
  ])('matches browser prepaint (%s %s %s %s)', (flag, choice, path, utc, expected) => {
    const source = readFileSync('index.html', 'utf8');
    const script = /<script>([\s\S]*?)<\/script>/.exec(source)![1]!.replace('__WMT_LOOKS_ON__', flag);
    const dom = new JSDOM('<html data-look="plain"><meta name="theme-color" content="#ffffff">', {
      url: 'https://example.test' + path, runScripts: 'outside-only',
    });
    try {
      if (choice) dom.window.localStorage.setItem('wmt.look', choice);
      dom.window.localStorage.setItem('wmt.look.prayers', JSON.stringify(prayers));
      const Clock = dom.window.Date;
      dom.window.Date = class extends Clock { constructor() { super(time(utc).getTime()); } } as DateConstructor;
      dom.window.eval(script);
      expect(dom.window.document.documentElement.dataset.look).toBe(expected);
      expect(dom.window.document.querySelector('meta')?.content).toBe(
        { plain: '#ffffff', dawn: '#f6f1e8', dusk: '#141118' }[expected as 'plain' | 'dawn' | 'dusk'],
      );
    } finally {
      dom.window.close();
    }
  });
});
