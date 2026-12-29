// FAMILY-GAME (Reviewer #830 23:05): the parts that don't wait on the plan's three questions.
import { describe, expect, it } from 'vitest';
import { familyGameEnabled, gameQuestions, teamNames } from './familyGame';
import { shownSurahs } from './knowASurah';

describe('FAMILY-GAME: setting up', () => {
  it('is off unless both switches are on', () => expect(familyGameEnabled).toBe(false));

  it('team names: what was typed, or "Team N" when blank', () => {
    expect(teamNames(['', ' The Okafors ', '', ''])).toEqual(['Team 1', 'The Okafors', 'Team 3', 'Team 4']);
  });

  it('questions only from the chosen surahs\' approved ones, each once, cut to how many', () => {
    const [a, b] = shownSurahs();
    const all = gameQuestions([a!.surah, b!.surah], 'all');
    expect(all).toHaveLength(a!.questions.length + b!.questions.length);
    expect(new Set(all.map((x) => `${x.entry.surah}:${x.q.question}`)).size).toBe(all.length);
    for (const x of all) expect([a!.surah, b!.surah]).toContain(x.entry.surah);
    expect(gameQuestions([a!.surah, b!.surah], 5)).toHaveLength(Math.min(5, all.length));
    expect(gameQuestions([999], 'all')).toEqual([]);
  });

  it('mixed: two different draws can come out in different orders', () => {
    const surahs = shownSurahs().map((e) => e.surah);
    let n = 0; const first = gameQuestions(surahs, 'all', () => 0).map((x) => x.q.question);
    const second = gameQuestions(surahs, 'all', () => { n = (n + 0.37) % 1; return n; }).map((x) => x.q.question);
    expect(second).not.toEqual(first);
    expect([...second].sort()).toEqual([...first].sort());
  });
});
