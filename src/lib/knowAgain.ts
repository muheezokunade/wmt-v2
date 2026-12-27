// KNOW-AGAIN (Reviewer, #830 27 Dec 14:03): the questions that come back after 1, 3, 7 and 30 days, five a day, private to the
// member. The database keeps only a key for each question (the first 16 hex of the sha256 of its words), so the words stay in
// the app's file and a reworded question starts fresh. Behind Know a surah's switch.
import { supabase } from './supabase';
import { shownSurahs, type KnownSurah, type SurahQuestion } from './knowASurah';

export async function questionKey(question: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(question)));
  return [...bytes.slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export type Returns = { allowed: number; due: Array<{ surah: number; question: string }> };
export type ReturnItem = { entry: KnownSurah; q: SurahQuestion; key: string };

export const surahReturnsKey = (space: string, user?: string) => ['surah-returns', space, user] as const;

export async function myReturns(space: string): Promise<Returns> {
  const { data, error } = await supabase().rpc('my_surah_returns', { p_space: space });
  if (error) throw error;
  return data as Returns;
}

export async function recordAnswers(space: string, surah: number, answers: Array<{ q: SurahQuestion; right: boolean }>): Promise<Returns> {
  const p_answers = await Promise.all(answers.map(async ({ q, right }) => ({ question: await questionKey(q.question), right })));
  // Each question once (the server refuses a repeat), and at most 30.
  const once = [...new Map(p_answers.map((a) => [a.question, a])).values()].slice(0, 30);
  const { data, error } = await supabase().rpc('record_surah_answers', { p_space: space, p_surah: surah, p_answers: once });
  if (error) throw error;
  return data as Returns;
}

/** Today's questions: the oldest due ones the app still has in its file, no more than the day allows. Keys the file no longer
 *  has (a reworded or removed question) are passed over, so they never take a place. */
export async function todaysReturns(returns: Returns): Promise<ReturnItem[]> {
  const known = new Map<string, ReturnItem>();
  for (const entry of shownSurahs()) for (const q of entry.questions) known.set(`${entry.surah}:${await questionKey(q.question)}`, { entry, q, key: '' });
  const out: ReturnItem[] = [];
  for (const due of returns.due) {
    if (out.length >= returns.allowed) break;
    const item = known.get(`${due.surah}:${due.question}`);
    if (item) out.push({ ...item, key: due.question });
  }
  return out;
}
