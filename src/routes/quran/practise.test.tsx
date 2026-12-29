// TRIVIA-PRACTICE (Reviewer #830 07:18): practising alone, the same file and the same returns.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { readerContent } from '../../lib/quranReader';
import { knownSurah, shownSurahs } from '../../lib/knowASurah';
import { practiseItems, scoreWords, sendAnswers, type PractiseAnswer } from '../../lib/practise';
import { PractiseList, PractiseQuiz } from './KnowASurah';

afterEach(cleanup);

// Stand-ins for what the Worker sends: no Qur'an text in the repo.
const load = vi.fn(async <T,>(path: string) => {
  const page = Number(/\/v1\/mushaf\/(\d+)/.exec(path)?.[1]);
  return { page, juz: 30, verses: [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ key: `103:${n}`, text: `[ayah ${n}]`, translation: `[translation ${n}]`, audio: null })) } as T;
}) as unknown as typeof readerContent;
const shown = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);

describe('TRIVIA-PRACTICE: which questions', () => {
  it('one surah\'s questions as the file has them, or every question in the file, mixed', () => {
    const asr = knownSurah(103)!;
    expect(practiseItems('103').map((i) => i.q)).toEqual(asr.questions);
    const all = practiseItems('all', () => 0.5);
    expect(all).toHaveLength(shownSurahs().reduce((n, e) => n + e.questions.length, 0));
    expect(new Set(all.map((i) => i.q.question))).toEqual(new Set(shownSurahs().flatMap((e) => e.questions.map((q) => q.question))));
    expect(practiseItems('999')).toEqual([]);
  });

  it('"6 of 8 right", never a percentage', () => {
    expect(scoreWords(6, 8)).toBe('6 of 8 right');
    expect(scoreWords(0, 5)).toBe('0 of 5 right');
  });
});

describe('TRIVIA-PRACTICE: sending answers', () => {
  const memory = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m }; };
  const asr = knownSurah(103)!, other = shownSurahs().find((e) => e.surah !== 103)!;

  it('one call a surah; a question answered twice in one sitting is sent once, with its FIRST answer', async () => {
    const record = vi.fn(async () => ({ allowed: 5, due: [] }));
    const answers: PractiseAnswer[] = [
      { surah: 103, question: asr.questions[0]!.question, right: false },
      { surah: other.surah, question: other.questions[0]!.question, right: true },
      { surah: 103, question: asr.questions[0]!.question, right: true },
    ];
    expect(await sendAnswers('space', 'u1', answers, memory(), record)).toBe(0);
    expect(record).toHaveBeenCalledTimes(2);
    expect(record).toHaveBeenCalledWith('space', 103, [{ q: asr.questions[0], right: false }]);
    expect(record).toHaveBeenCalledWith('space', other.surah, [{ q: other.questions[0], right: true }]);
  });

  it('one kept from an earlier sitting gives way to the newer answer', async () => {
    const store = memory();
    store.setItem('wmt.practise.unsent.u1.space', JSON.stringify([{ surah: 103, question: asr.questions[0]!.question, right: false }]));
    const record = vi.fn(async () => ({ allowed: 5, due: [] }));
    expect(await sendAnswers('space', 'u1', [{ surah: 103, question: asr.questions[0]!.question, right: true }], store, record)).toBe(0);
    expect(record).toHaveBeenCalledWith('space', 103, [{ q: asr.questions[0], right: true }]);
  });

  it('kept for one member in one Space: on a shared phone the next person never sends them as theirs', async () => {
    const store = memory();
    const offline = vi.fn(async () => { throw new TypeError('offline'); });
    expect(await sendAnswers('space', 'u1', [{ surah: 103, question: asr.questions[1]!.question, right: true }], store, offline)).toBe(1);
    const sent = vi.fn(async () => ({ allowed: 5, due: [] }));
    expect(await sendAnswers('space', 'u2', [], store, sent)).toBe(0);
    expect(sent).not.toHaveBeenCalled();
    expect(await sendAnswers('other-space', 'u1', [], store, sent)).toBe(0);
    expect(sent).not.toHaveBeenCalled();
    expect(await sendAnswers('space', 'u1', [], store, sent)).toBe(0);
    expect(sent).toHaveBeenCalledWith('space', 103, [{ q: asr.questions[1], right: true }]);
  });

  it('refused for good (left the Space): dropped, not kept for ever; a dropped line is kept', async () => {
    const store = memory();
    const refused = vi.fn(async () => { throw Object.assign(new Error('not_allowed'), { code: '42501' }); });
    expect(await sendAnswers('space', 'u1', [{ surah: 103, question: asr.questions[1]!.question, right: true }], store, refused)).toBe(0);
    expect(store.m.size).toBe(0);
    const line = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
    expect(await sendAnswers('space', 'u1', [{ surah: 103, question: asr.questions[1]!.question, right: true }], store, line)).toBe(1);
  });

  it('what doesn\'t reach us is kept and sent again next time; a question the file no longer has is dropped', async () => {
    const store = memory();
    const failing = vi.fn(async (_s: string, surah: number) => { if (surah === 103) throw new Error('offline'); return { allowed: 5, due: [] }; });
    const answers: PractiseAnswer[] = [{ surah: 103, question: asr.questions[1]!.question, right: true }, { surah: 103, question: 'A reworded question', right: true }];
    expect(await sendAnswers('space', 'u1', answers, store, failing)).toBe(1);
    const ok = vi.fn(async () => ({ allowed: 5, due: [] }));
    expect(await sendAnswers('space', 'u1', [], store, ok)).toBe(0);
    expect(ok).toHaveBeenCalledWith('space', 103, [{ q: asr.questions[1], right: true }]);
    expect(store.m.size).toBe(0);
  });
});

describe('TRIVIA-PRACTICE: the screen', () => {
  it('the list: All the surahs, then each surah', () => {
    shown(<PractiseList />);
    expect(screen.getByRole('link', { name: /All the surahs/ }).getAttribute('href')).toBe('/grow/quran/know/practise-all');
    expect(screen.getByRole('link', { name: new RegExp(knownSurah(103)!.name) }).getAttribute('href')).toBe('/grow/quran/know/practise-103');
  });

  it('a wrong answer opens its ayah; the end says "N of M right", lists the missed and says they come back tomorrow; answers are sent', async () => {
    const asr = knownSurah(103)!;
    const items = practiseItems('103');
    const onAnswers = vi.fn();
    const user = userEvent.setup();
    shown(<PractiseQuiz items={items} title={asr.name} load={load} onAnswers={onAnswers} />);
    for (const [i, item] of items.entries()) {
      await user.click(screen.getByRole('button', { name: i === 0 ? item.q.wrong[0]! : item.q.answer }));
      if (i === 0) expect(screen.getByText(`Not quite. The answer is ${item.q.answer}.`)).toBeTruthy();
      await user.click(screen.getByRole('button', { name: i + 1 < items.length ? 'Next question' : 'See how you did' }));
    }
    expect(screen.getByRole('heading', { name: `${items.length - 1} of ${items.length} right` })).toBeTruthy();
    expect(screen.getByText('The ones you missed come back tomorrow.')).toBeTruthy();
    expect(screen.queryByText(/%/)).toBeNull();
    expect(onAnswers).toHaveBeenCalledTimes(1);
    expect(onAnswers.mock.calls[0]![0]).toEqual(items.map((it, i) => ({ surah: 103, question: it.q.question, right: i !== 0 })));
  });

  it('a question can\'t be answered twice: once picked, its choices lock, and the first answer is the one counted', async () => {
    const items = practiseItems('103');
    const onAnswers = vi.fn();
    const user = userEvent.setup();
    const view = shown(<PractiseQuiz items={items} title="Al-'Asr" load={load} onAnswers={onAnswers} />);
    await user.click(screen.getByRole('button', { name: items[0]!.q.wrong[0]! }));
    const right = screen.getByRole('button', { name: new RegExp(`^${items[0]!.q.answer.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) }) as HTMLButtonElement;
    expect(right.disabled).toBe(true);
    await user.click(right);
    view.unmount();
    expect(onAnswers.mock.calls[0]![0]).toEqual([{ surah: 103, question: items[0]!.q.question, right: false }]);
  });

  it('leaving halfway still sends what was answered, once', async () => {
    const items = practiseItems('103');
    const onAnswers = vi.fn();
    const user = userEvent.setup();
    const view = shown(<PractiseQuiz items={items} title="Al-'Asr" load={load} onAnswers={onAnswers} />);
    await user.click(screen.getByRole('button', { name: items[0]!.q.answer }));
    view.unmount();
    expect(onAnswers).toHaveBeenCalledTimes(1);
    expect(onAnswers.mock.calls[0]![0]).toEqual([{ surah: 103, question: items[0]!.q.question, right: true }]);
  });
});

it('TRIVIA-PRACTICE: with its switch off, Know a surah shows no Practise row', async () => {
  const { KnowASurahList } = await import('./KnowASurah');
  shown(<KnowASurahList />);
  expect(screen.queryByText('Practise')).toBeNull();
});

describe('TRIVIA-PRACTICE: Today\'s five, with the switch on', () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });
  const five = async () => {
    vi.stubEnv('VITE_KNOW_SURAH', 'true'); vi.stubEnv('VITE_QURAN_TRIVIA', 'true'); vi.resetModules();
    const { ReturnQuiz } = await import('./KnowASurah');
    const { knownSurah: known } = await import('../../lib/knowASurah');
    const asr = known(103)!;
    return { ReturnQuiz, items: [0, 2, 3].map((i) => ({ entry: asr, q: asr.questions[i]!, key: String(i).repeat(16) })) };
  };

  it('"Done for today. 2 of 3 right." when some are right', async () => {
    const { ReturnQuiz, items } = await five();
    const user = userEvent.setup();
    shown(<ReturnQuiz items={items} load={load} />);
    for (const [i, it] of items.entries()) {
      await user.click(screen.getByRole('button', { name: i === 0 ? it.q.wrong[0]! : it.q.answer }));
      await user.click(screen.getByRole('button', { name: i < 2 ? 'Next question' : 'See how you did' }));
    }
    expect(screen.getByRole('heading', { name: 'Done for today. 2 of 3 right.' })).toBeTruthy();
    expect(screen.getByText('Questions come back after 1, 3, 7 and 30 days.')).toBeTruthy();
  });

  it('with none right, no count: "Done for today." and "These come back tomorrow."', async () => {
    const { ReturnQuiz, items } = await five();
    const user = userEvent.setup();
    shown(<ReturnQuiz items={items} load={load} />);
    for (const [i, it] of items.entries()) {
      await user.click(screen.getByRole('button', { name: it.q.wrong[0]! }));
      await user.click(screen.getByRole('button', { name: i < 2 ? 'Next question' : 'See how you did' }));
    }
    expect(screen.getByRole('heading', { name: 'Done for today.' })).toBeTruthy();
    expect(screen.getByText('These come back tomorrow.')).toBeTruthy();
    expect(screen.queryByText(/0 of 3/)).toBeNull();
  });
});

it('TRIVIA-PRACTICE (c840, 6): with none right, no count: "Done." and "These come back tomorrow."', async () => {
  const items = practiseItems('103');
  const user = userEvent.setup();
  shown(<PractiseQuiz items={items} title="Al-‘Asr" load={load} />);
  for (const [i, item] of items.entries()) {
    await user.click(screen.getByRole('button', { name: item.q.wrong[0]! }));
    await user.click(screen.getByRole('button', { name: i + 1 < items.length ? 'Next question' : 'See how you did' }));
  }
  expect(screen.getByRole('heading', { name: 'Done.' })).toBeTruthy();
  expect(screen.getByText('These come back tomorrow.')).toBeTruthy();
  expect(screen.queryByText(/0 of \d+ right/)).toBeNull();
});
