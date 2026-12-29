/**
 * FAMILY-GAME (Reviewer #830 23:05; plan 08:0x): one phone, teams, a host who presses everything. No timer, no points
 * for speed, nothing taken away for a wrong answer, no account for those in the room, and nothing kept about who
 * answered what: this module holds no storage and sends nothing. Questions are Know a surah's approved ones only.
 */
import { knowSurahEnabled } from './knowSurahSwitch';
import { shownSurahs, type KnownSurah, type SurahQuestion } from './knowASurah';

/** Its own build switch, off, and only where Know a surah's is on too. */
export const familyGameEnabled = knowSurahEnabled && import.meta.env.VITE_FAMILY_GAME === 'true';

export const MIN_TEAMS = 2, MAX_TEAMS = 4;
export type GameQuestion = { entry: KnownSurah; q: SurahQuestion };
export type HowMany = 5 | 10 | 'all';

/** "Team 1", "Team 2"…: a typed name wins, a blank one falls back. Names live only while the game is open. */
export const teamNames = (typed: ReadonlyArray<string>) => typed.map((name, i) => name.trim().slice(0, 24) || `Team ${i + 1}`);

/** The chosen surahs' approved questions, mixed, then cut to how many. Unknown surahs are passed over. */
export function gameQuestions(surahs: ReadonlyArray<number>, howMany: HowMany, random: () => number = Math.random): GameQuestion[] {
  const chosen = new Set(surahs);
  const items = shownSurahs().filter((e) => chosen.has(e.surah)).flatMap((entry) => entry.questions.map((q) => ({ entry, q })));
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [items[i], items[j]] = [items[j]!, items[i]!];
  }
  return howMany === 'all' ? items : items.slice(0, howMany);
}
