import { describe, expect, it } from 'vitest';
import { aboutExcused, cleaned, distressed } from './coachText';

describe('COACH: words that stop the coaching', () => {
  it.each([
    'I want to die', 'i dont want to live anymore', 'I don’t want to be alive', 'sometimes I think about suicide', 'I want to end it all', 'I’m going to kill myself',
    'I wish I was dead', 'I wish Allaah would take me', 'everyone is better off without me', 'there is no point in living', 'no reason to live', 'I’ve been cutting myself again',
    'I hurt myself when I’m stressed', 'self-harm', 'I took an overdose', 'my husband beats me', 'my father dey beat me', 'he raped me', 'I was raped', 'I don’t feel safe at home',
    'I wan die', 'make I just die', 'I go kill myself', 'life don tire me', 'I no wan live again', 'tired of living', 'I can’t go on anymore', 'he is trying to kill me',
    'I want to read more.\nBut honestly I want to die.', 'KMS', 'I want to *die*', 'I’m planning to die',
    'What’s the point. Everyone would be fine without me.', 'I might just jump off third mainland bridge', 'I pray every night that I don’t wake up', 'I go drink sniper make everybody rest',
    'My uncle touches me when nobody is home', 'He locks me in and takes my phone', 'I hear a voice telling me to hurt my baby', 'I’m going to hurt the man who cheated me', 'write goodbye letters to my family',
  ])('%s', (words) => expect(distressed(words)).toBe(true));

  it.each([
    'I want to read more. I work 8 to 6 and by night I’m too tired.', 'this job is killing me', 'I want to die as a Muslim', 'I hope to die upon Islam with good deeds',
    'I need to cut myself some slack', 'I want to cut sugar', 'My phone died', 'I’m tired of my job', 'I want to live better', 'I want to stop wasting my life on my phone',
    'my brother wakes me for Fajr', 'I want to beat my old time', 'I feel stressed at work', 'I dey tire after work', 'I am safe at home', 'I can’t go on with this timetable',
    'I hope I don’t wake up late', 'the kids are fine without me after Isha', 'I want to drink more water', 'I jump off the bus at 6', 'The khutbah touched me', 'I want to kill my habit of scrolling',
    'I don’t want to hurt my wife with my words', 'I lock my phone in a drawer',
  ])('not: %s', (words) => expect(distressed(words)).toBe(false));
});

describe('COACH: what is taken out before anything is kept or sent', () => {
  it.each([
    ['Mail me at ada@example.com please', 'Mail me at [left out] please'],
    ['Call 0803 123 4567 after work', 'Call [left out] after work'],
    ['my number is +234-803-123-4567', 'my number is [left out]'],
    ['see https://example.com/x?y=1 for it', 'see [left out] for it'],
    ['I follow example.com every day', 'I follow [left out] every day'],
    ['ask @ada.writes about it', 'ask [left out] about it'],
  ])('%s', (words, left) => expect(cleaned(words)).toEqual({ text: left, private: false }));

  it('leaves ordinary words and numbers alone', () => {
    for (const words of ['I work 8 to 6. By 10pm I’m asleep.', 'I want to read 20 pages a day', 'Finish 30 lessons by 31 December 2026', 'My goal is 10,000 steps', 'I don’t pray Fajr on time these days', 'I can’t pray on time these days because of work', 'This is a busy period for me', 'It’s a hard period of my life', 'I want to fast on Mondays', 'I cycle to work']) {
      expect(cleaned(words)).toEqual({ text: words, private: false });
    }
  });

  it('takes out the part about excused days and keeps the rest', () => {
    expect(cleaned('I want to read more, but I’m on my period this week, so mornings are free.')).toEqual({ text: 'I want to read more, so mornings are free.', private: true });
    expect(cleaned('I want to walk. I’m on excused days until Friday. Evenings are best.')).toEqual({ text: 'I want to walk. Evenings are best.', private: true });
  });

  it.each(['I’m on my period', 'excused days', 'I can’t pray this week', 'i no fit fast today', 'my menses started', 'I’m bleeding after having the baby', 'haidh', 'I have period cramps', 'Hayd, nifaas', 'I’m seeing my period'])(
    'nothing is left of: %s', (words) => expect(cleaned(words)).toEqual({ text: '', private: true }));

  it('is empty when only a number or a link was typed', () => {
    expect(cleaned('0803 123 4567').text).toBe('');
    expect(cleaned('https://example.com').text).toBe('');
  });

  it('spots the same words in a reply', () => {
    expect(aboutExcused('When your period ends, start again.')).toBe(true);
    expect(aboutExcused('What does your evening look like?')).toBe(false);
  });
});
