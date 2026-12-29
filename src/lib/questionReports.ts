// QUESTION-REPORT (Reviewer #830 23:05 and 29 Dec 09:32): "Something wrong with this question?" on every answered Know a
// surah question, and the admins' list. The database keeps only a key for each question (the same key as KNOW-AGAIN), so the
// words stay in the app's file; the admin list passes over keys the file doesn't have. Behind Know a surah's switch.
import { useEffect, useState } from 'react';
import { knownSurahs, type SurahQuestion } from './knowASurah';
import { questionKey } from './knowAgain';
import { supabase } from './supabase';
import { onWithdrawnChange, setWithdrawnTexts, withdrawnTexts } from './withdrawnStore';

export type ReportChoice = 'answer' | 'unclear' | 'other';
export const REPORT_CHOICES: ReadonlyArray<{ value: ReportChoice; label: string }> = [
  { value: 'answer', label: 'The answer is wrong' },
  { value: 'unclear', label: 'The question isn’t clear' },
  { value: 'other', label: 'Something else' },
];
export const NOTE_MAX = 500;
export const REPORT_SENT = 'Thank you. We’ll look at it.';
export const REPORT_ALREADY = 'You’ve told us about this one. Thank you.';
/** c840, 2: after 20 in a day. */
export const REPORT_LIMIT = 'That’s 20 reports today. Thank you. You can send more tomorrow.';

/** Each question in the file, by key: worked out once. */
let byKey: Promise<Map<string, { surah: number; q: SurahQuestion }>> | null = null;
export function questionsByKey() {
  byKey ??= (async () => {
    const all = knownSurahs.flatMap((e) => e.questions.map((q) => ({ surah: e.surah, q })));
    const keys = await Promise.all(all.map((x) => questionKey(x.q.question)));
    return new Map(keys.map((k, i) => [k, all[i]!]));
  })();
  return byKey;
}

/** The words of the withdrawn keys the file has. */
export async function withdrawnWords(keys: ReadonlyArray<string>): Promise<Set<string>> {
  const known = await questionsByKey();
  return new Set(keys.flatMap((k) => { const hit = known.get(k); return hit ? [hit.q.question] : []; }));
}

const CACHE = (space: string) => `wmt.withdrawn.${space}`;
type Store = Pick<Storage, 'getItem' | 'setItem'>;
const store = (): Store | null => { try { return window.localStorage; } catch { return null; } };

export async function readWithdrawn(space: string): Promise<string[]> {
  const { data, error } = await supabase().from('withdrawn_questions').select('question').eq('space_id', space);
  if (error) throw error;
  return (data ?? []).map((row: { question: string }) => row.question);
}

/**
 * Keeps the withdrawn list up to date for this Space. Offline, the last list the phone read is used; a phone that has never
 * read it shows every question (Reviewer 09:32).
 */
export async function refreshWithdrawn(space: string, read = readWithdrawn, s: Store | null = store()): Promise<void> {
  let keys: string[];
  try {
    keys = await read(space);
    try { s?.setItem(CACHE(space), JSON.stringify(keys)); } catch { /* a full or blocked store: the list still works for now */ }
  } catch {
    try { keys = JSON.parse(s?.getItem(CACHE(space)) ?? '[]') as string[]; } catch { keys = []; }
  }
  setWithdrawnTexts(await withdrawnWords(keys));
}

/** Re-renders when the list changes, so a withdrawn question drops out of what's showing. */
export function useWithdrawnQuestions(space: string, enabled: boolean) {
  const [, bump] = useState(0);
  useEffect(() => onWithdrawnChange(() => bump((n) => n + 1)), []);
  useEffect(() => { if (enabled && space) void refreshWithdrawn(space); }, [space, enabled]);
  return withdrawnTexts();
}

export async function reportQuestion(space: string, surah: number, q: SurahQuestion, choice: ReportChoice, note: string): Promise<'sent' | 'already' | 'limit'> {
  const { data, error } = await supabase().rpc('report_question', {
    p_space: space, p_surah: surah, p_question: await questionKey(q.question), p_choice: choice,
    p_note: note.trim() ? note.trim().slice(0, NOTE_MAX) : null,
  });
  if (error) throw error;
  return data === 'already' || data === 'limit' ? data : 'sent';
}

export type ReportedQuestion = {
  surah: number; question: string; reports: number; answer: number; unclear: number; other: number; notes: string[];
  first_at: string; last_at: string;
};
export type ShownReport = ReportedQuestion & { words: SurahQuestion; surahName: string };

/** Reports about keys the app's file no longer has (a reworded or removed question): one row, so they can be cleared. */
export type GoneReports = { keys: string[]; reports: number };
export type AdminReports = { shown: ShownReport[]; gone: GoneReports };

/** The admin list, with each question's words; keys the file doesn't have are gathered into `gone` (c840, 1). */
export async function reportsForAdmin(space: string): Promise<AdminReports> {
  const { data, error } = await supabase().rpc('question_reports_for_admin', { p_space: space });
  if (error) throw error;
  return withWords((data ?? []) as ReportedQuestion[]);
}
export async function withWords(rows: ReportedQuestion[]): Promise<AdminReports> {
  const known = await questionsByKey();
  const shown: ShownReport[] = [];
  const gone: GoneReports = { keys: [], reports: 0 };
  for (const row of rows) {
    const hit = known.get(row.question);
    const surahName = knownSurahs.find((e) => e.surah === hit?.surah)?.name;
    if (hit && surahName) shown.push({ ...row, surah: hit.surah, words: hit.q, surahName });
    else { gone.keys.push(row.question); gone.reports += row.reports; }
  }
  return { shown, gone };
}

export async function lookedAt(space: string, question: string) {
  const { error } = await supabase().rpc('question_looked_at', { p_space: space, p_question: question });
  if (error) throw error;
}
export async function withdraw(space: string, surah: number, question: string) {
  const { error } = await supabase().rpc('withdraw_question', { p_space: space, p_surah: surah, p_question: question });
  if (error) throw error;
}
export async function bringBack(space: string, question: string) {
  const { error } = await supabase().rpc('restore_question', { p_space: space, p_question: question });
  if (error) throw error;
}
