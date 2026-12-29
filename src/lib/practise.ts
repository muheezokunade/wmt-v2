// TRIVIA-PRACTICE (Reviewer #830 00:12, 07:18): practising Know a surah's questions alone. The same file and the same
// returns as a surah's quiz (#971, #980): no second bank and no second set of intervals. Answers go through
// record_surah_answers, one call a surah (it takes one surah, at most 30 answers). What doesn't reach us is kept on the phone
// and sent again, so leaving halfway still counts what was answered.
import { recordAnswers } from './knowAgain';
import { knownSurah, shownSurahs, type KnownSurah, type SurahQuestion } from './knowASurah';

export type PractiseItem = { entry: KnownSurah; q: SurahQuestion };
export type PractiseAnswer = { surah: number; question: string; right: boolean };

/** One surah's questions, or every question in the file ("all"), mixed. */
export function practiseItems(which: string, random: () => number = Math.random): PractiseItem[] {
  const entries = which === 'all' ? shownSurahs() : shownSurahs().filter((e) => String(e.surah) === which);
  const items = entries.flatMap((entry) => entry.questions.map((q) => ({ entry, q })));
  if (which !== 'all') return items;
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [items[i], items[j]] = [items[j]!, items[i]!];
  }
  return items;
}

/** "6 of 8 right": never a percentage. */
export const scoreWords = (right: number, total: number) => `${right} of ${total} right`;

/** Reviewer c840, 3: kept for one member in one Space, as the journal's drafts are, so a shared phone never sends them as someone else's. */
const UNSENT = (user: string, space: string) => `wmt.practise.unsent.${user}.${space}`;
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const store = (): Store | null => { try { return window.localStorage; } catch { return null; } };

function readUnsent(s: Store | null, key: string): PractiseAnswer[] {
  try { return JSON.parse(s?.getItem(key) ?? '[]') as PractiseAnswer[]; } catch { return []; }
}

/** Reviewer c840, 4: refused for good (not a member of that Space any more, or answers it won't take): dropped, not kept. */
function refusedForGood(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return code === '42501' || code === '22023';
}

/**
 * Sends answers, one call a surah, with any kept from before. What fails is kept for next time; a question answered
 * twice in one sitting is sent once (its first answer); one kept from an earlier sitting gives way to the new one.
 * Returns how many didn't reach us.
 */
export async function sendAnswers(space: string, user: string, answers: PractiseAnswer[], s: Store | null = store(), record = recordAnswers): Promise<number> {
  const key = UNSENT(user, space);
  // In one sitting a question's FIRST answer counts, so a second try can't hide a miss (Reviewer #830 07:47); the screens
  // lock a question once answered, so this is belt and braces. Across sittings, the newer answer counts.
  const first = new Map<string, PractiseAnswer>();
  for (const a of answers) if (!first.has(`${a.surah}:${a.question}`)) first.set(`${a.surah}:${a.question}`, a);
  const all = [...readUnsent(s, key), ...first.values()];
  const last = new Map(all.map((a) => [`${a.surah}:${a.question}`, a]));
  const bySurah = new Map<number, PractiseAnswer[]>();
  for (const a of last.values()) bySurah.set(a.surah, [...(bySurah.get(a.surah) ?? []), a]);
  const kept: PractiseAnswer[] = [];
  await Promise.all([...bySurah].map(async ([surah, list]) => {
    const entry = knownSurah(surah);
    const known = list.flatMap((a) => { const q = entry?.questions.find((x) => x.question === a.question); return q ? [{ q, right: a.right }] : []; });
    for (let i = 0; i < known.length; i += 30) {
      const part = known.slice(i, i + 30);
      try { await record(space, surah, part); } catch (error) {
        if (!refusedForGood(error)) kept.push(...part.map(({ q, right }) => ({ surah, question: q.question, right })));
      }
    }
  }));
  try { if (kept.length) s?.setItem(key, JSON.stringify(kept)); else s?.removeItem(key); } catch { /* a full store: they go next time they're answered */ }
  return kept.length;
}
