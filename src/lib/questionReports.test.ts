// QUESTION-REPORT (Reviewer #830 09:32): the withdrawn list, offline, and the admin list's words.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { knownSurahs, shownSurahs } from './knowASurah';
import { questionKey } from './knowAgain';
import { practiseItems } from './practise';
import { refreshWithdrawn, withWords, type ReportedQuestion } from './questionReports';
import { setWithdrawnTexts } from './withdrawnStore';
import { needsYou, type AdminCounts } from './adminPages';

afterEach(() => setWithdrawnTexts(new Set()));
const memory = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m }; };
const first = knownSurahs[0]!, q = first.questions[0]!;

describe('QUESTION-REPORT: a withdrawn question', () => {
  it('is left out of every list that comes from shownSurahs: a surah\'s quiz, Practise and the rest', async () => {
    await refreshWithdrawn('space', async () => [await questionKey(q.question)], memory());
    const entry = shownSurahs().find((e) => e.surah === first.surah)!;
    expect(entry.questions.map((x) => x.question)).not.toContain(q.question);
    expect(entry.questions).toHaveLength(first.questions.length - 1);
    expect(practiseItems('all').map((x) => x.q.question)).not.toContain(q.question);
  });

  it('offline: the last list the phone kept is used', async () => {
    const store = memory();
    await refreshWithdrawn('space', async () => [await questionKey(q.question)], store);
    setWithdrawnTexts(new Set());
    await refreshWithdrawn('space', async () => { throw new Error('offline'); }, store);
    expect(shownSurahs().flatMap((e) => e.questions).map((x) => x.question)).not.toContain(q.question);
  });

  it('a phone that has never read the list shows every question', async () => {
    await refreshWithdrawn('space', async () => { throw new Error('offline'); }, memory());
    expect(shownSurahs().reduce((n, e) => n + e.questions.length, 0)).toBe(knownSurahs.filter((e) => shownSurahs().some((s) => s.surah === e.surah)).reduce((n, e) => n + e.questions.length, 0));
  });

  it('brought back: it shows again', async () => {
    const store = memory();
    await refreshWithdrawn('space', async () => [await questionKey(q.question)], store);
    await refreshWithdrawn('space', async () => [], store);
    expect(shownSurahs().find((e) => e.surah === first.surah)!.questions.map((x) => x.question)).toContain(q.question);
  });
});

describe('QUESTION-REPORT: the admin list', () => {
  const row = (question: string): ReportedQuestion => ({ surah: first.surah, question, reports: 2, answer: 1, unclear: 1, other: 0, notes: [], first_at: '', last_at: '' });
  it('shows each question\'s words; keys the file doesn\'t have are gathered into one row (c840, 1)', async () => {
    const { shown, gone } = await withWords([row(await questionKey(q.question)), row('0123456789abcdef'), row('fedcba9876543210')]);
    expect(shown).toHaveLength(1);
    expect(shown[0]!.words.question).toBe(q.question);
    expect(shown[0]!.surahName).toBe(first.name);
    expect(gone).toEqual({ keys: ['0123456789abcdef', 'fedcba9876543210'], reports: 4 });
  });

  it('the admin home: "Questions reported" only with Know a surah on, and when the count has it', async () => {
    const counts: AdminCounts = { reports: 0, missed: 0, extensions: null, pauses: 0, changes: 0, problems: 0, shop: null };
    const who = { admin: true, owner: false, moderator: false, ownerSettings: false, platform: false, shop: false, wmt: true };
    expect(needsYou({ ...counts, questions: 2 }, who).rows.map((r) => r.label)).not.toContain('Questions reported');
    vi.stubEnv('VITE_KNOW_SURAH', 'true'); vi.resetModules();
    const on = await import('./adminPages');
    expect(on.needsYou(counts, who).rows.map((r) => r.label)).not.toContain('Questions reported');
    expect(on.needsYou({ ...counts, questions: 2 }, who).rows).toContainEqual({ to: '/admin/questions', label: 'Questions reported', count: 2 });
    expect(on.adminGroupsFor(who).flatMap((g) => g.pages).map((p) => p.to)).toContain('/admin/questions');
    vi.unstubAllEnvs(); vi.resetModules();
  });
});

vi.mock('./supabase', () => ({ supabase: () => { throw new Error('not in these tests'); } }));
