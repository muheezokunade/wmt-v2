// KNOW-A-SURAH (Reviewer, #830 26 Dec 19:32): short surahs, what each ayah means, then a few questions. The words are
// the approved ones in docs/content/know-a-surah.json, used exactly as they are: our own words from a named tafsir, one
// block for each surah, and the list grows. The ayaat and their translations are never in this file or the repo: the
// page reads them from the Qur'an Worker. Built switched off (VITE_KNOW_SURAH), so nothing shows until it's on.
import data from '../../docs/content/know-a-surah.json';
import { mushafAyah } from './quranFocusMetadata';
import { pageForAyah } from './quranIndex';
import { withdrawnTexts } from './withdrawnStore';

export { knowSurahEnabled } from './knowSurahSwitch';

export type SurahQuestion = {
  question: string;
  /** The right choice. */
  answer: string;
  wrong: string[];
  /** The ayah to show when the answer is wrong; null shows the introduction. */
  ayah: number | null;
  /** Ayah numbers and counts: shown in their own order, never mixed. */
  keepOrder?: boolean;
  /** The order to show them in, when the natural order isn't simply by number. */
  order?: string[];
};
export type KnownSurah = {
  surah: number;
  name: string;
  /** What members see: the tafsir's name, and that the words are our own. */
  source: string;
  /** Who approved the words and when: kept in the file, never shown. */
  approved: string;
  about: string;
  /** One for each ayah, in order. */
  explanations: string[];
  questions: SurahQuestion[];
};

export const knownSurahs: readonly KnownSurah[] = data as KnownSurah[];
export const knownSurah = (surah: number) => knownSurahs.find((entry) => entry.surah === surah) ?? null;

/** Why a block can't be shown as it is, or [] when it can. The app leaves such a block out; the tests fail on it. */
export function surahProblems(entry: KnownSurah): string[] {
  const problems: string[] = [];
  const total = mushafAyah(entry.surah, 1)?.total;
  if (!total) return [`surah ${entry.surah} doesn't exist`];
  if (!entry.name.trim() || !entry.source.trim() || !entry.about.trim()) problems.push('a name, source and introduction are needed');
  if (!entry.approved?.trim()) problems.push('no approval');
  if (/approv/i.test(entry.source)) problems.push('the approval is in what members see');
  if (entry.explanations.length !== total) problems.push(`${entry.explanations.length} explanations for ${total} ayaat`);
  if (entry.explanations.some((text) => !text.trim())) problems.push('an empty explanation');
  if (entry.questions.length === 0) problems.push('no questions');
  entry.questions.forEach((q, index) => {
    const at = `question ${index + 1}`;
    const choices = [q.answer, ...q.wrong];
    if (!q.question.trim()) problems.push(`${at} has no words`);
    if (choices.length < 2 || choices.length > 4) problems.push(`${at} has ${choices.length} choices`);
    if (new Set(choices.map((choice) => choice.trim().toLowerCase())).size !== choices.length) problems.push(`${at} repeats a choice`);
    if (choices.some((choice) => !choice.trim())) problems.push(`${at} has an empty choice`);
    if (q.ayah !== null && (!Number.isInteger(q.ayah) || q.ayah < 1 || q.ayah > total)) problems.push(`${at} points at ayah ${q.ayah}`);
    if (q.order && (q.order.length !== choices.length || q.order.some((choice) => !choices.includes(choice)))) problems.push(`${at}'s order isn't its choices`);
    if (q.order && !q.keepOrder) problems.push(`${at} has an order but isn't kept in order`);
  });
  return problems;
}

/** The surahs that can be shown, in the file's order. */
/** The surahs ready to show, each without any question an admin has withdrawn (QUESTION-REPORT). */
export const shownSurahs = () => {
  const gone = withdrawnTexts();
  return knownSurahs.filter((entry) => surahProblems(entry).length === 0)
    .map((entry) => (gone.size && entry.questions.some((q) => gone.has(q.question)) ? { ...entry, questions: entry.questions.filter((q) => !gone.has(q.question)) } : entry))
    .filter((entry) => entry.questions.length > 0);
};

const byNumber = new Intl.Collator('en', { numeric: true });

/** The choices as they're shown: mixed, except where the order is kept (ayah numbers and counts). */
export function choicesFor(q: SurahQuestion, random: () => number = Math.random): string[] {
  const choices = [q.answer, ...q.wrong];
  if (q.keepOrder) return q.order ? [...q.order] : choices.sort(byNumber.compare);
  for (let i = choices.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [choices[i], choices[j]] = [choices[j]!, choices[i]!];
  }
  return choices;
}

/** The Mushaf pages the surah's ayaat are printed on, in order (most short surahs are on one). */
export function surahPages(entry: KnownSurah): number[] {
  const pages = entry.explanations.map((_, index) => pageForAyah(`${entry.surah}:${index + 1}`)?.page);
  return [...new Set(pages.filter((page): page is number => page !== undefined))];
}
