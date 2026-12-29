import { render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { arcNow, inWords } from '../../lib/arcNow';
import { DayArc } from './DayArc';

const prayers = [
  ['Fajr', '05:45'], ['Dhuhr', '12:56'], ['Asr', '16:11'], ['Maghrib', '18:40'], ['Isha', '19:52'],
].map(([label, time]: string[]) => ({ label: label!, time: time!, key: label!.toLowerCase(), hour: Number(time!.slice(0, 2)) + Number(time!.slice(3)) / 60 }));
const live = { sunriseHour: 6.95 };
afterEach(() => { delete document.documentElement.dataset.look; });

describe('ARC-NOW: which prayer the day is in, and the line under the %', () => {
  it('lights the prayer whose time it is, and counts down to the next', () => {
    expect(arcNow(prayers, 17, 23, live)).toEqual({ current: 'Asr', next: 'Maghrib in 1h 40m' });
    expect(arcNow(prayers, 13, 23, live)).toEqual({ current: 'Dhuhr', next: 'Asr in 3h 11m' });
  });
  it('after Isha the line counts down to the lock', () => {
    expect(arcNow(prayers, 21, 23, live)).toEqual({ current: 'Isha', next: 'Locks in 2h' });
  });
  it('Fajr ends at sunrise: nothing lit from then until Dhuhr, and the line still counts down', () => {
    expect(arcNow(prayers, 6.5, 23, live).current).toBe('Fajr');
    expect(arcNow(prayers, 7.5, 23, live)).toEqual({ current: null, next: 'Dhuhr in 5h 26m' });
  });
  it('with no saved sunrise, Fajr is lit for its first hour only', () => {
    expect(arcNow(prayers, 6.5, 23, { sunriseHour: null }).current).toBe('Fajr');
    expect(arcNow(prayers, 6.8, 23, { sunriseHour: null }).current).toBeNull();
  });
  it('before Fajr nothing is lit, and the line counts down to it', () => {
    expect(arcNow(prayers, 5, 23, live)).toEqual({ current: null, next: 'Fajr in 45m' });
  });
  it('never less than "in 1m", and never "now"', () => {
    expect(arcNow(prayers, 18 + 39.5 / 60, 23, live).next).toBe('Maghrib in 1m');
    expect(inWords(0)).toBe('1m');
    expect(inWords(1 / 120)).toBe('1m');
    expect(inWords(2)).toBe('2h');
  });
  it('nothing once the day has locked, on the preview, or when the arc may not light (stale, stand-in, excused, paused)', () => {
    expect(arcNow(prayers, 23.2, 23, live)).toEqual({ current: null, next: null });
    expect(arcNow(prayers, null, 23, live)).toEqual({ current: null, next: null });
    expect(arcNow(prayers, 17, 23, null)).toEqual({ current: null, next: null });
    expect(arcNow([], 17, 23, live)).toEqual({ current: null, next: null });
  });
});

const arc = (nowHour: number | null, now: typeof live | null, closes: string | null = '11:00pm') => render(
  <DayArc prayers={prayers} startHour={5} endHour={23} nowHour={nowHour} tasks={[]} figure={53} unit="%" subline="of today" closes={closes ?? undefined} now={now} />,
);

describe('ARC-NOW on the arc (Dawn and Dusk draw it; Plain lights only the name)', () => {
  it('one prayer is lit and the ones after it are hollow', () => {
    document.documentElement.dataset.look = 'dawn';
    const { container } = arc(17, live);
    expect(container.querySelectorAll('[data-lit]')).toHaveLength(1);
    expect(container.querySelectorAll('[data-ahead]')).toHaveLength(2);
    expect(container.querySelector('[data-arc-next]')?.textContent).toBe('Maghrib in 1h 40m');
  });
  it('keeps the line\'s room with nothing in it when the arc may not light, so nothing below moves', () => {
    const { container } = arc(17, null);
    expect(container.querySelector('[data-lit]')).toBeNull();
    expect(container.querySelector('[data-ahead]')).toBeNull();
    const line = container.querySelector('[data-arc-next]');
    expect(line).not.toBeNull();
    expect(line?.textContent).toBe('');
  });
  it('after the lock: nothing lit and no words, the room still kept', () => {
    const { container } = arc(23.3, live);
    expect(container.querySelector('[data-lit]')).toBeNull();
    expect(container.querySelector('[data-arc-next]')?.textContent).toBe('');
  });
  it('in Plain the name is lit and no dots are added, since Plain\'s dots are actions', () => {
    delete document.documentElement.dataset.look;
    const { container } = arc(17, live);
    expect(container.querySelector('[data-ahead]')).toBeNull();
    const lit = [...container.querySelectorAll('tspan')].filter((t) => /PlainHere/.test(t.getAttribute('class') ?? ''));
    expect(lit.map((t) => t.textContent)).toEqual(['Asr', '4:11pm']);
    expect(container.querySelector('[data-arc-next]')?.textContent).toBe('Maghrib in 1h 40m');
  });
  it('a day with no lock (before their first day, or nothing to do) has no line at all', () => {
    const { container } = arc(17, live, null);
    expect(container.querySelector('[data-arc-next]')).toBeNull();
  });
  it('is never announced on its own', () => {
    const { container } = arc(17, live);
    expect(container.querySelector('[aria-live]')).toBeNull();
  });
});
