import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import texts from './adhkaarTexts.json';
import { adhkaarDay, doneToday, entriesOf, isDone, keepPlace, placeIn, setForNow, shown, shownSource, startAt, type AdhkaarSet, type Dhikr } from './adhkaar';

const SETS: AdhkaarSet[] = ['morning', 'evening', 'salah', 'everyday'];
const all = SETS.flatMap((set) => entriesOf(set, false));
const at = (time: string) => new Date(`2027-01-05T${time}:00`);
const said = (entries: Dhikr[]) => Object.fromEntries(entries.map((entry) => [entry.id, entry.times]));
const letters = (text = '') => text.normalize('NFKD').replace(/[^\p{L}\s]/gu, '').replace(/ٱ/g, 'ا');

describe('the adhkaar texts', () => {
  it('are what the script copied: a text changed by hand, or a new one, fails here', () => {
    const unticked = texts.sets.map((set) => ({ ...set, entries: set.entries.map((entry) => ({ ...entry, checked: false })) }));
    expect(createHash('sha256').update(JSON.stringify(unticked)).digest('hex')).toBe(texts.digest);
    expect(texts.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(texts.licence).toContain('MIT License');
    expect(texts.licence).toContain('Permission is hereby granted');
  });

  it('has the four sets, each entry once, all with words, a title and a number of times', () => {
    expect(SETS.map((set) => entriesOf(set, false).length)).toEqual([19, 19, 13, 38]);
    expect(new Set(all.map((entry) => entry.id)).size).toBe(all.length);
    for (const entry of all) {
      expect(entry.title, entry.id).toBeTruthy();
      expect([1, 3, 4, 33, 100], entry.id).toContain(entry.times);
      expect(Boolean(entry.ayat) || Boolean(entry.arabic && entry.latin && entry.meaning), entry.id).toBe(true);
    }
  });

  it('holds no words about rewards, and nothing from the collection but what is listed', () => {
    const known = ['arabic', 'ayat', 'checked', 'id', 'latin', 'meaning', 'note', 'source', 'times', 'title'];
    for (const entry of all) expect(Object.keys(entry).filter((key) => !known.includes(key)), entry.id).toEqual([]);
  });

  it('holds no Qur’an: a whole ayah has no text, and one inside a du’a is a marker', () => {
    for (const entry of all.filter((item) => item.ayat)) {
      if (!entry.arabic) { expect(entry.meaning, entry.id).toBeUndefined(); continue; }
      const markers = entry.arabic.match(/\{[^}]+\}/g) ?? [];
      expect(markers.length, entry.id).toBe(1);
      expect(markers[0], entry.id).toMatch(/^\{\d+:\d+:\d+-\d+\/\d+( \d+:\d+:\d+-\d+\/\d+)*\}$/);
      expect(entry.meaning?.match(/\{ayah\}/g), entry.id).toHaveLength(1);
      if (entry.latin) expect(entry.latin.match(/\{ayah\}/g), entry.id).toHaveLength(1);
    }
    // Two words of each ayah that must not be here, letters only.
    const everything = letters(all.map((entry) => entry.arabic).join(' '));
    for (const words of ['سخر لنا', 'اليه راجعون', 'همزات الشياطين', 'لا تاخذه', 'الله احد', 'برب الفلق', 'برب الناس', 'يقوم الحساب']) expect(everything).not.toContain(words);
  });
});

describe('what members may see', () => {
  const one = { ...all[0]!, id: 'a', checked: false };
  const two = { ...all[0]!, id: 'b', checked: true };
  it('on the live app is only what has been checked', () => {
    expect(shown([one, two], true).map((entry) => entry.id)).toEqual(['b']);
    expect(shown([one, two], false)).toHaveLength(2);
    for (const set of SETS) expect(entriesOf(set, true).every((entry) => entry.checked)).toBe(true);
  });
  it('is only the checked ones in a build for the live app, without being asked', () => {
    vi.stubEnv('VITE_WMT_BUILD', 'production');
    expect(shown([one, two]).map((entry) => entry.id)).toEqual(['b']);
    vi.unstubAllEnvs();
  });
  it('shows a source without the collection’s shorthand', () => {
    expect(shownSource('HR. Muslim No. 2691 and No. 2692, from Abu Hurairah')).toBe('Muslim 2691 and 2692, from Abu Hurairah');
    expect(shownSource('HR al-Bukhari No. 3293')).toBe('al-Bukhari 3293');
    expect(shownSource('HR. at-Tirmidzi: 2879')).toBe('at-Tirmidzi 2879');
    expect(shownSource('Sahih at-Targhib wat Tarhib 1/413 No. 653')).toBe('Sahih at-Targhib wat Tarhib 1/413 No. 653');
    expect(shownSource('QS. Ibrahim: 41')).toBe('');
    expect(shownSource('Sharh Shahih Muslim, 5: 84')).toBe('Sharh Shahih Muslim, 5: 84');
    for (const entry of all) expect(shownSource(entry.source), entry.id).not.toMatch(/\bHR\b|[a-z] No\. \d/i);
  });
});

describe('the set for the time of day', () => {
  it('is the morning’s from 03:00 to 15:00, then the evening’s', () => {
    expect(['02:59', '03:00', '14:59', '15:00', '23:30'].map((time) => setForNow(at(time)))).toEqual(['evening', 'morning', 'morning', 'evening', 'evening']);
  });
  it('belongs to the evening before until 03:00', () => {
    expect(adhkaarDay(at('02:59'))).not.toBe(adhkaarDay(at('03:00')));
    expect(adhkaarDay(at('23:30'))).toBe(adhkaarDay(new Date('2027-01-06T01:00:00')));
  });
});

describe('the place kept on this phone', () => {
  afterEach(() => { window.localStorage.clear(); vi.restoreAllMocks(); });
  const morning = entriesOf('morning', false);
  const now = at('08:00');

  it('is each person’s own, and starts again the next day', () => {
    keepPlace('one', 'morning', { ...placeIn('one', 'morning', now), at: morning[4]!.id, counts: { [morning[4]!.id]: 1 } });
    expect(placeIn('one', 'morning', at('14:00')).at).toBe(morning[4]!.id);
    expect(placeIn('two', 'morning', now).counts).toEqual({});
    expect(placeIn('one', 'evening', now).counts).toEqual({});
    expect(placeIn('one', 'morning', new Date('2027-01-06T08:00:00')).counts).toEqual({});
  });
  it('is kept for this visit when the phone won’t keep anything', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full'); });
    keepPlace('three', 'morning', { ...placeIn('three', 'morning', now), counts: { x: 2 } });
    expect(placeIn('three', 'morning', now).counts).toEqual({ x: 2 });
    vi.restoreAllMocks();
    keepPlace('three', 'morning', placeIn('three', 'morning', now));
    expect(JSON.parse(window.localStorage.getItem('wmt.adhkaar.three')!).morning.counts).toEqual({ x: 2 });
  });
  it('survives a broken or strange value', () => {
    for (const value of ['{', '[]', 'null', '{"morning":{"day":"x"}}', `{"morning":{"day":"${adhkaarDay(now)}","counts":null}}`]) {
      window.localStorage.setItem('wmt.adhkaar.one', value);
      expect(placeIn('one', 'morning', now).counts, value).toEqual({});
    }
  });
  it('after Salah starts again once done, or an hour after it was left', () => {
    const salah = entriesOf('salah', false);
    const place = { ...placeIn('one', 'salah', now), counts: { [salah[0]!.id]: 3 } };
    keepPlace('one', 'salah', place);
    expect(placeIn('one', 'salah', at('08:59')).counts).toEqual(place.counts);
    expect(placeIn('one', 'salah', at('09:01')).counts).toEqual({});
    keepPlace('one', 'salah', { ...place, counts: said(salah) });
    expect(placeIn('one', 'salah', now).counts).toEqual({});
  });
  it('done stays done for the day while it’s said again, and not into the next', () => {
    keepPlace('one', 'morning', { ...placeIn('one', 'morning', now), counts: { [morning[0]!.id]: 1 }, done: true });
    const place = placeIn('one', 'morning', at('14:00'));
    expect([doneToday(morning, place), isDone(morning, place)]).toEqual([true, false]);
    expect(doneToday(morning, placeIn('one', 'morning', new Date('2027-01-06T08:00:00')))).toBe(false);
    expect(doneToday([], place)).toBe(false);
  });
  it('opens at the place it was left, or the first one not said', () => {
    const place = placeIn('one', 'morning', now);
    expect(startAt(morning, place)).toBe(0);
    expect(startAt(morning, { ...place, at: morning[7]!.id })).toBe(7);
    expect(startAt(morning, { ...place, at: morning[0]!.id, counts: said(morning.slice(0, 2)) })).toBe(2);
    expect(isDone(morning, { ...place, counts: said(morning) })).toBe(true);
    expect(isDone(morning, { ...place, counts: said(morning.slice(1)) })).toBe(false);
    expect(isDone([], place)).toBe(false);
  });
});
