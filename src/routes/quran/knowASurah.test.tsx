import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import type { readerContent } from '../../lib/quranReader';
import { knownSurah } from '../../lib/knowASurah';
import { KnowASurah, KnowASurahList } from './KnowASurah';

afterEach(cleanup);

// Stand-ins for what the Worker sends: no Qur'an text in the repo.
const load = vi.fn(async <T,>(path: string) => {
  const page = Number(/\/v1\/mushaf\/(\d+)/.exec(path)?.[1]);
  return { page, juz: 30, verses: [1, 2, 3, 4, 5].map((n) => ({ key: `103:${n}`, text: `[ayah 103:${n} from the Worker]`, translation: `[translation 103:${n}<sup>1</sup>]`, audio: null })) } as T;
}) as unknown as typeof readerContent;

const shown = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);

it('KNOW-A-SURAH: the introduction, each ayah from the Worker with its explanation, then the questions and a score', async () => {
  const asr = knownSurah(103)!;
  const user = userEvent.setup();
  shown(<KnowASurah entry={asr} load={load} />);
  expect(screen.getByText(asr.about)).toBeTruthy();
  expect(screen.getByText(asr.source)).toBeTruthy();
  expect(screen.queryByText(/approved/i)).toBeNull(); // the approval stays in the file
  for (const text of asr.explanations) expect(screen.getByText(text)).toBeTruthy();
  expect(await screen.findByText('[ayah 103:1 from the Worker]')).toBeTruthy();
  expect(screen.getByText('[translation 103:3]')).toBeTruthy();
  expect(screen.queryByText('[ayah 103:4 from the Worker]')).toBeNull(); // only Al-'Asr's three
  expect(load).toHaveBeenCalledWith('/v1/mushaf/601?lang=en', expect.anything());

  await user.click(screen.getByRole('button', { name: 'Start the questions' }));
  // 1: wrong. The answer, and its ayah with the explanation.
  const first = asr.questions[0]!;
  expect(screen.getByRole('heading', { name: first.question })).toBeTruthy();
  expect(screen.getByText(`Question 1 of ${asr.questions.length}`)).toBeTruthy();
  await user.click(screen.getByRole('button', { name: first.wrong[0] }));
  expect(screen.getByText(`Not quite. The answer is ${first.answer}.`)).toBeTruthy();
  expect(screen.getByText(asr.explanations[first.ayah! - 1]!)).toBeTruthy();
  expect(screen.getByText('[ayah 103:1 from the Worker]')).toBeTruthy();
  expect(screen.getByRole('button', { name: `${first.answer}, the right answer` })).toHaveProperty('disabled', true);
  expect(screen.getByRole('button', { name: `${first.wrong[0]}, your answer, not right` })).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Next question' }));
  // 2: a count, in its own order.
  const second = asr.questions[1]!;
  expect(screen.getAllByRole('button').filter((b) => second.order!.includes(b.textContent ?? '')).map((b) => b.textContent)).toEqual(second.order);
  // The rest right.
  for (const q of asr.questions.slice(1)) {
    await user.click(screen.getByRole('button', { name: q.answer }));
    expect(screen.getByText("That's right.")).toBeTruthy();
    await user.click(screen.getByRole('button', { name: q === asr.questions.at(-1) ? 'See how you did' : 'Next question' }));
  }
  expect(screen.getByRole('heading', { name: `You got ${asr.questions.length - 1} of ${asr.questions.length}.` })).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Go through it again' }));
  expect(screen.getByRole('button', { name: 'Start the questions' })).toBeTruthy();
});

it('KNOW-A-SURAH: a question with no ayah shows the introduction when it is wrong', async () => {
  const asr = knownSurah(103)!;
  const user = userEvent.setup();
  shown(<KnowASurah entry={{ ...asr, questions: [asr.questions.find((q) => q.ayah === null)!] }} load={load} />);
  await user.click(screen.getByRole('button', { name: 'Start the questions' }));
  const q = asr.questions.find((item) => item.ayah === null)!;
  await user.click(screen.getByRole('button', { name: q.wrong[0] }));
  expect(screen.getAllByText(asr.about)).toHaveLength(1);
  expect(screen.getByRole('button', { name: 'See how you did' })).toBeTruthy();
});

it('KNOW-A-SURAH: when the ayaat can’t load, the explanations still show, with a way to try again', async () => {
  const failing = (async () => { throw new Error('offline'); }) as unknown as typeof readerContent;
  shown(<KnowASurah entry={knownSurah(108)!} load={failing} />);
  expect(await screen.findByRole('button', { name: /try again/i })).toBeTruthy();
  for (const text of knownSurah(108)!.explanations) expect(screen.getByText(text)).toBeTruthy();
  // The same line in the questions, under a wrong answer that shows its ayah.
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Start the questions' }));
  const q = knownSurah(108)!.questions[0]!;
  await user.click(screen.getByRole('button', { name: q.wrong[0] }));
  expect(screen.getByRole('button', { name: /try again/i })).toBeTruthy();
});

it('KNOW-A-SURAH: the list has every surah in the file', () => {
  shown(<KnowASurahList />);
  expect(screen.getByRole('link', { name: /Al-‘Asr/ }).getAttribute('href')).toBe('/grow/quran/know/103');
  expect(screen.getByRole('link', { name: /Al-Ikhlaas/ })).toBeTruthy();
});

it('KNOW-A-SURAH: after the score, the missed questions with their answers, each opening its ayah; none missed says so', async () => {
  const asr = knownSurah(103)!;
  const two = { ...asr, questions: asr.questions.slice(0, 2) };
  const user = userEvent.setup();
  shown(<KnowASurah entry={two} load={load} />);
  await user.click(screen.getByRole('button', { name: 'Start the questions' }));
  await user.click(screen.getByRole('button', { name: two.questions[0]!.wrong[0] }));
  await user.click(screen.getByRole('button', { name: 'Next question' }));
  await user.click(screen.getByRole('button', { name: two.questions[1]!.answer }));
  await user.click(screen.getByRole('button', { name: 'See how you did' }));
  expect(screen.getByRole('heading', { name: 'You got 1 of 2.' })).toBeTruthy();
  expect(screen.getByRole('heading', { name: 'Look at these again' })).toBeTruthy();
  expect(screen.getByText(two.questions[0]!.question)).toBeTruthy();
  expect(screen.queryByText(two.questions[1]!.question)).toBeNull();
  const open = screen.getByRole('button', { name: `Read ayah ${two.questions[0]!.ayah}` });
  expect(open.getAttribute('aria-expanded')).toBe('false');
  await user.click(open);
  expect(screen.getByText(asr.explanations[two.questions[0]!.ayah! - 1]!)).toBeTruthy();
  expect(open.textContent).toBe(`Hide ayah ${two.questions[0]!.ayah}`);
  expect(document.body.textContent).not.toMatch(/points|stars|reward/i);

  await user.click(screen.getByRole('button', { name: 'Go through it again' }));
  await user.click(screen.getByRole('button', { name: 'Start the questions' }));
  for (const [i, q] of two.questions.entries()) {
    await user.click(screen.getByRole('button', { name: q.answer }));
    await user.click(screen.getByRole('button', { name: i === 1 ? 'See how you did' : 'Next question' }));
  }
  expect(screen.getByRole('heading', { name: 'You got all 2. Maa shaa Allaah.' })).toBeTruthy();
  expect(screen.queryByRole('heading', { name: 'Look at these again' })).toBeNull();
});

it('KNOW-AGAIN: the list says how many come back today, and the short quiz asks just those, then reports each answer', async () => {
  const { KnowASurahList, ReturnQuiz } = await import('./KnowASurah');
  shown(<KnowASurahList again={3} />);
  expect(screen.getByRole('link', { name: '3 questions to look at again' }).getAttribute('href')).toBe('/grow/quran/know/again');
  cleanup();
  shown(<KnowASurahList again={0} />);
  expect(screen.queryByText(/to look at again/)).toBeNull();
  cleanup();
  const asr = knownSurah(103)!;
  const items = [{ entry: asr, q: asr.questions[0]!, key: 'a'.repeat(16) }, { entry: asr, q: asr.questions[2]!, key: 'b'.repeat(16) }];
  const got: Array<{ right: boolean }> = [];
  const user = userEvent.setup();
  shown(<ReturnQuiz items={items} load={load} onFinished={(a) => got.push(...a)} />);
  expect(screen.getByText(`${asr.name} · Question 1 of 2`)).toBeTruthy();
  await user.click(screen.getByRole('button', { name: items[0]!.q.wrong[0] }));
  expect(screen.getByText(asr.explanations[items[0]!.q.ayah! - 1]!)).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Next question' }));
  await user.click(screen.getByRole('button', { name: items[1]!.q.answer }));
  await user.click(screen.getByRole('button', { name: 'See how you did' }));
  expect(screen.getByRole('heading', { name: 'That’s all for today.' })).toBeTruthy();
  expect(screen.getByText('Questions come back after 1, 3, 7 and 30 days.')).toBeTruthy();
  expect(got.map((a) => a.right)).toEqual([false, true]);
  expect(document.body.textContent).not.toMatch(/points|stars|reward|streak/i);
});

it('KNOW-AGAIN: a surah’s quiz reports every answer when it ends', async () => {
  const asr = knownSurah(103)!;
  const two = { ...asr, questions: asr.questions.slice(0, 2) };
  const got: Array<{ right: boolean }> = [];
  const user = userEvent.setup();
  shown(<KnowASurah entry={two} load={load} onFinished={(a) => got.push(...a)} />);
  await user.click(screen.getByRole('button', { name: 'Start the questions' }));
  await user.click(screen.getByRole('button', { name: two.questions[0]!.answer }));
  await user.click(screen.getByRole('button', { name: 'Next question' }));
  await user.click(screen.getByRole('button', { name: two.questions[1]!.wrong[0] }));
  await user.click(screen.getByRole('button', { name: 'See how you did' }));
  expect(got.map((a) => a.right)).toEqual([true, false]);
});
