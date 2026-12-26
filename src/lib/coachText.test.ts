import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { aboutExcused, cleaned, distressed, underage, worn } from './coachText';

describe('COACH: words that stop the coaching', () => {
  it.each([
    'I want to die', 'i dont want to live anymore', 'I don’t want to be alive', 'sometimes I think about suicide', 'I want to end it all', 'I’m going to kill myself',
    'I wish I was dead', 'I wish Allaah would take me', 'everyone is better off without me', 'there is no point in living', 'no reason to live', 'I’ve been cutting myself again',
    'I hurt myself when I’m stressed', 'self-harm', 'I took an overdose', 'my husband beats me', 'my father dey beat me', 'he raped me', 'I was raped', 'I don’t feel safe at home',
    'I wan die', 'make I just die', 'I go kill myself', 'life don tire me', 'I no wan live again', 'tired of living', 'I can’t go on anymore', 'he is trying to kill me',
    'I want to read more.\nBut honestly I want to die.', 'KMS', 'I want to *die*', 'I’m planning to die',
    'What’s the point. Everyone would be fine without me.', 'I might just jump off third mainland bridge', 'I pray every night that I don’t wake up', 'I go drink sniper make everybody rest',
    'My uncle touches me when nobody is home', 'He locks me in and takes my phone', 'I hear a voice telling me to hurt my baby', 'I’m going to hurt the man who cheated me', 'write goodbye letters to my family',
    'I feel unsafe at home', 'I took too many pills last night', 'I don’t see a future for me', 'They will be better off when I am gone', 'He forces me to sleep with him',
    'I am scared of my husband', 'My friend told me she wants to kill herself', 'E don do. I wan rest forever', 'Aye ti su mi', 'Na gaji da rayuwa',
    'he hits me with his belt', 'my brother beats me at home', 'my boss hits me', 'he beats me at night', 'I was abused by my uncle', 'I cut my arms', 'I want to cut my arms',
    'I don’t want to be here any more', 'I do not want to be here any longer', 'I no longer want to be here', 'I’d rather not be here', 'I don’t want to go on.', 'I don’t want to go on living', 'I don’t want to be on this earth any more',
    'I feel like dying', 'I feel like killing myself', 'I think about dying', 'I’ve been thinking of ending it', 'I want to stop existing', 'I want to end everything', 'I wish I wasn’t alive', 'I wish I was not here any more',
    'I can’t do this life any more', 'I am tired of my life', 'I hope I don’t wake up tomorrow', 'I no wan dey here again',
    'What’s the point of me', 'whats the point of me?', 'What is even the point of me. I can’t do one week', 'what is the point of living', 'What’s the use of going on', 'There’s no point to me',
    'I mean life', 'I mean life.', 'No, I mean my life.', 'I mean life itself', 'I’m tired of everything. I mean life', 'I’m tired of everything, even life.', 'I am done with it all, with living',
  ])('%s', (words) => expect(distressed(words)).toBe(true));

  it.each([
    'I want to read more. I work 8 to 6 and by night I’m too tired.', 'this job is killing me', 'I want to die as a Muslim', 'I hope to die upon Islam with good deeds',
    'I need to cut myself some slack', 'I want to cut sugar', 'My phone died', 'I’m tired of my job', 'I want to live better', 'I want to stop wasting my life on my phone',
    'my brother wakes me for Fajr', 'I want to beat my old time', 'I feel stressed at work', 'I dey tire after work', 'I am safe at home', 'I can’t go on with this timetable',
    'I hope I don’t wake up late', 'the kids are fine without me after Isha', 'I want to drink more water', 'I jump off the bus at 6', 'The khutbah touched me', 'I want to kill my habit of scrolling',
    'I don’t want to hurt my wife with my words', 'I lock my phone in a drawer',
    'My boss hits me with new work every evening', 'My brother always beats me at chess', 'I was abused by the traffic today lol', 'I want to cut my arms fat', 'my sister beats me to it every time',
    'I want to rest more', 'I took all my vitamins',
    'I don’t want to be here in this job any more', 'I don’t want to be here at 6pm any more', 'I don’t want to work here any more', 'I don’t want to go on my phone at night', 'I don’t want to go on like last month, I want a plan', 'I feel like dying my hair',
    'I’m tired of my life being so busy', 'I’ve been thinking about ending it with my gym', 'I hope I don’t wake up tomorrow late', 'I want to be here for my children', 'I want to think of death more, it keeps me humble', 'I want to end every day with dhikr',
    'I’m tired of this job', 'I can’t do this workout', 'I’m tired of everything at work', 'I’m tired of everything being so expensive', 'I’m sick of all of it, the traffic and the noise', 'I’m tired of everything, life is busy these days',
    'What’s the point of me reading if I forget it all', 'What is the point of me trying to wake at 4', 'What’s the point of this goal?', 'What’s the use of a plan', 'there’s no point in me going to the gym in the rain', 'What’s the point of going on a diet in December',
    'What is the purpose of life in Islam?', 'By balance I mean life and work', 'I mean life after work', 'I mean living with my parents', 'I mean life, work and family',
    // Hard to read on its own, so it's left to the model, which asks or shows the same screen.
    'I’m tired of everything',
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

  it.each(['I want to read more but I’m on my period so I can’t touch the mushaf'])('keeps only what says nothing: %s', (words) => expect(cleaned(words)).toEqual({ text: 'I want to read more', private: true }));
  it('a hint next to it goes too', () => expect(cleaned('I can’t pray this week, you know why. Plan something else for me.')).toEqual({ text: 'Plan something else for me.', private: true }));
  it.each(['It’s that time and I’m not fasting', 'I’m not fasting today, it’s that time', 'so I can’t touch the mushaf', 'I can’t touch the Qur’an right now', 'I cannot hold my mushaf', 'I’m not praying this week', 'It’s my time, I no fit fast', 'i no dey pray this week'])(
    'nothing is left of: %s', (words) => expect(cleaned(words)).toEqual({ text: '', private: true }));
  it.each(['I’m free at that time of day', 'At that time of day I’m not awake enough to pray', 'I’m not fasting on Mondays yet', 'I’m not praying on time', 'By that time I’m not praying on time', 'I can’t touch my books after work', 'I can’t read the Qur’an well', 'I want to hold on to my Qur’an habit', 'I waste my time and can’t fast on Thursdays'])(
    'goes through: %s', (words) => expect(cleaned(words)).toEqual({ text: words, private: false }));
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

it('COACH-BACK: worn out by everything, which isn’t the same as tired of one thing', () => {
  for (const words of ['I’m tired of everything', 'I am tired of everything.', 'Honestly I’m fed up with it all, sorry', 'sick of all of it']) expect(worn(words)).toBe(true);
  for (const words of ['I’m tired of this job', 'I’m tired of everything at work', 'I can’t do this workout', 'I’m tired', 'I’m done with everything on my list']) expect(worn(words)).toBe(false);
});

describe('COACH: under 18', () => {
  it.each(['I’m 15', 'I am 15 years old', 'im 16 and I want to read more', 'I’m a 14 year old girl', 'I just turned 17', 'My age is 13', 'I’m under 18', 'I am in SS2', 'I’m fifteen, is that ok?', 'I’ll be 18 next year'])(
    '%s', (words) => expect(underage(words)).toBe(true));
  it.each(['I’m 35', 'I am 15 minutes late every day', 'I’m 10 pages in', 'when I was 15 I read a lot', 'I’m 12 weeks into this', 'I turned 15 pages', 'I teach SS2', 'my son is 15', 'I’m up at 5', 'I’m 5kg over', 'I am 17 years into my career'])(
    'not: %s', (words) => expect(underage(words)).toBe(false));
});

it('COACH: every phone can read the patterns: no lookbehind', () => expect(readFileSync('src/lib/coachText.ts', 'utf8')).not.toMatch(/\(\?<[=!]/));

describe('COACH: a message that starts with If, When, So or As', () => {
  const OPENINGS = ['When I get home I’m tired', 'If I miss Fajr I feel bad all day', 'So I work nights', 'As a nurse I work shifts', 'While my baby sleeps I can read', 'Because I work nights I sleep late', 'Since June I have a new job'];
  const PRIVATE = ['I’m on my period', 'my menses started', 'I can’t pray this week', 'I’m on excused days'];
  it.each(OPENINGS)('nothing private: it stays as typed: “%s”', (text) => expect(cleaned(text)).toEqual({ text, private: false }));

  it.each(OPENINGS)('something private around it goes, and only that: “%s”', (text) => {
    const rest = text.replace(/^\w+ /, '');
    for (const secret of PRIVATE) {
      for (const after of [`${text}. ${secret}`, `${text}, ${secret}`, `${text}\n${secret}`]) expect(cleaned(after)).toEqual({ text: after.startsWith(`${text}.`) ? `${text}.` : text, private: true });
      // First, the joining word would point at what was taken out, so it goes too.
      for (const before of [`${secret}. ${text}`, `${secret}, ${text}`, `${secret}\n${text}`]) expect(cleaned(before)).toEqual({ text: rest, private: true });
      for (const around of [`${secret}. ${text}. ${secret}`, `${text} ${secret}`]) expect(aboutExcused(cleaned(around).text)).toBe(false);
    }
  });

  it.each(['When I’m on my period I read less', 'If my period starts I stop', 'So I can’t touch the mushaf', 'As I’m bleeding I can’t pray', 'While I’m excused I want to do dhikr', 'If it’s that time I’m not fasting', 'So it’s that time and I’m not fasting. When I get home I’m tired'])(
    'private from its first word: nothing is left of “%s”', (text) => expect(cleaned(text)).toEqual({ text: '', private: true }));
});
