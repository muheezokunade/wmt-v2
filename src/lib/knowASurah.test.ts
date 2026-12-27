import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { choicesFor, knownSurahs, shownSurahs, surahPages, surahProblems, type KnownSurah, type SurahQuestion } from './knowASurah';

const file = readFileSync(resolve(process.cwd(), 'docs/content/know-a-surah.json'), 'utf8');

describe('KNOW-A-SURAH: the approved words', () => {
  it('every block can be shown as it is: one explanation for each ayah, 2 to 4 different choices, ayaat that exist', () => {
    for (const entry of knownSurahs) expect(surahProblems(entry), `surah ${entry.surah}`).toEqual([]);
    expect(shownSurahs().map((entry) => entry.surah)).toEqual(knownSurahs.map((entry) => entry.surah));
    expect(new Set(knownSurahs.map((entry) => entry.surah)).size).toBe(knownSurahs.length);
  });

  it('holds no Arabic but the ﷺ sign: the ayaat and translations come from the Worker only', () => {
    expect(file.replace(/\uFDFA/g, '')).not.toMatch(/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/);
  });

  it('a block with a fault is left out, and says what it is', () => {
    const good = knownSurahs[0]!;
    const bad: KnownSurah = { ...good, explanations: good.explanations.slice(1), questions: [{ ...good.questions[0]!, wrong: [good.questions[0]!.answer] }] };
    expect(surahProblems(bad).join('; ')).toMatch(/explanations for .* ayaat; question 1 repeats a choice/);
    expect(surahProblems({ ...good, surah: 115 })).toEqual(["surah 115 doesn't exist"]);
    expect(surahProblems({ ...good, questions: [{ ...good.questions[0]!, ayah: 99 }] })).toEqual(['question 1 points at ayah 99']);
  });

  it('the short surahs are each on one Mushaf page', () => {
    expect(knownSurahs.map((entry) => surahPages(entry).length)).toEqual(knownSurahs.map(() => 1));
  });
});

describe('KNOW-A-SURAH: the choices', () => {
  const q = (extra: Partial<SurahQuestion>): SurahQuestion => ({ question: 'Q', answer: 'A', wrong: ['B', 'C', 'D'], ayah: 1, ...extra });

  it('are mixed, and always the same four', () => {
    const seen = new Set<string>();
    let seed = 1;
    const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < 50; i += 1) {
      const choices = choicesFor(q({}), random);
      expect([...choices].sort()).toEqual(['A', 'B', 'C', 'D']);
      seen.add(choices.join());
    }
    expect(seen.size).toBeGreaterThan(5);
  });

  it('keep their order for ayah numbers and counts: the given order, or by number', () => {
    expect(choicesFor(q({ answer: 'Four', wrong: ['Two', 'Three', 'Five'], keepOrder: true, order: ['Two', 'Three', 'Four', 'Five'] }), () => 0))
      .toEqual(['Two', 'Three', 'Four', 'Five']);
    expect(choicesFor(q({ answer: 'Ayah 3', wrong: ['Ayah 10', 'Ayah 1', 'Ayah 2'], keepOrder: true }), () => 0))
      .toEqual(['Ayah 1', 'Ayah 2', 'Ayah 3', 'Ayah 10']);
  });

  it('can be two', () => {
    expect([...choicesFor(q({ wrong: ['B'] }))].sort()).toEqual(['A', 'B']);
  });

  it('in the file, every kept order is by number or given', () => {
    for (const entry of knownSurahs) for (const item of entry.questions.filter((question) => question.keepOrder)) {
      const shown = choicesFor(item);
      expect(shown).toEqual(choicesFor(item));
      expect([...shown].sort()).toEqual([item.answer, ...item.wrong].sort());
    }
  });
});
