import { expect, it } from 'vitest';
import { entriesOf } from './adhkaar';
import { findDuas } from './adhkaarSearch';

const titles = (typed: string) => findDuas(typed, false).map((entry) => entry.title);

it.each([
  ['sleep', 'Supplication Before Sleeping'],
  ['bed', 'Supplication Before Sleeping'],
  ['toilet', 'Supplication Entering the Bathroom'],
  ['masjid', 'Supplication Leaving the Mosque'],
  ['wudu', 'Supplication Before Performing Ablution'],
  ['dua for travel', 'Travel Supplication'],
  ['RAIN', 'Supplication When it Rains'],
  ['iftar', 'Supplication for Breaking the Fast'],
  ['fasting', 'Supplication for Breaking the Fast'],
  ['wake up', 'Supplication Upon Waking Up'],
  ['leave house', 'Supplication Leaving the House'],
  ['prayer for rain', 'Supplication When it Rains'],
  ['sayyidul istighfaar', 'The Best Supplication for Seeking Forgiveness (Sayyid al-Istighfar)'],
])('"%s" finds "%s"', (typed, title) => expect(titles(typed)).toContain(title));

it('what has the word in its title comes before what has it inside', () => {
  expect(titles('debt').slice(0, 2)).toEqual(['Supplication When in Debt', 'Supplication for Protection from Laziness, Sadness, and Debt']);
});
it('"prayer" finds what has that word, and not every supplication', () => {
  expect(titles('prayer').slice(0, 3).every((title) => title.startsWith('Prayer'))).toBe(true);
  expect(titles('prayer').length).toBeLessThan(10);
});
it('finds how it’s said, and the Arabic without its marks', () => {
  const title = 'Supplication Leaving the Bathroom';
  expect(titles('ghufranak')).toContain(title);
  expect(titles(entriesOf('everyday', false).find((e) => e.title === title)!.arabic!.normalize('NFD').replace(/\p{M}/gu, ''))).toContain(title);
});
it('nothing typed, or what isn’t there, finds nothing', () => {
  for (const typed of ['', ' ', '!?', 'zzqx']) expect(titles(typed)).toEqual([]);
});
it('on the live app once it’s open to everyone, only what’s checked is found', () => {
  expect(findDuas('sleep', true).every((entry) => entry.checked)).toBe(true);
});
