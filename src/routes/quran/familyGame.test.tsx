// FAMILY-GAME, "Family Qur'an night" (Reviewer #830 08:01): the screens, start to end.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { knownSurah, shownSurahs } from '../../lib/knowASurah';
import { playersFrom } from '../../lib/familyGame';
import type { readerContent } from '../../lib/quranReader';
import { FamilyGamePage, FamilyNight, FamilySetup, type GameSetup } from './FamilyGame';

afterEach(() => { cleanup(); vi.useRealTimers(); });

// Stand-ins for what the Worker sends: no Qur'an text in the repo.
const load = vi.fn(async <T,>(path: string) => {
  const page = Number(/\/v1\/mushaf\/(\d+)/.exec(path)?.[1]);
  return { page, juz: 30, verses: shownSurahs().flatMap((e) => e.explanations.map((_, i) => ({ key: `${e.surah}:${i + 1}`, text: `[ayah ${i + 1}]`, translation: `[translation ${i + 1}]`, audio: null }))) } as T;
}) as unknown as typeof readerContent;
const seeded = (seed = 1) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const routed = (ui: React.ReactNode) => {
  const router = createMemoryRouter([{ path: '/grow/quran/know/family', element: ui }, { path: '/grow/quran/know', element: <p>The list</p> }], { initialEntries: ['/grow/quran/know/family'] });
  return render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router} /></QueryClientProvider>);
};
const surah = shownSurahs().find((e) => e.questions.length > 4)!;
/** A second at a time, so each tick's re-render sets the next timer. */
const seconds = async (n: number) => { for (let i = 0; i < n; i += 1) await act(async () => { vi.advanceTimersByTime(1000); }); };

describe('FAMILY-GAME: setting up', () => {
  it('two names to start, up to eight; blanks become "Player N"; tonight\'s surah; nothing stored', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const got: GameSetup[] = [];
    const user = userEvent.setup();
    render(<MemoryRouter><FamilySetup onStart={(g) => got.push(g)} /></MemoryRouter>);
    expect(screen.getAllByRole('textbox')).toHaveLength(2);
    for (let i = 0; i < 6; i += 1) await user.click(screen.getByRole('button', { name: 'Add a name' }));
    expect(screen.getAllByRole('textbox')).toHaveLength(8);
    expect(screen.queryByRole('button', { name: 'Add a name' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Remove player 8' }));
    await user.type(screen.getByRole('textbox', { name: "Player 1's name" }), 'Yusuf');
    await user.type(screen.getByRole('textbox', { name: "Player 3's name" }), 'Yusuf');
    expect((screen.getByRole('button', { name: 'Start' }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole('radio', { name: surah.name }));
    await user.click(screen.getByRole('button', { name: 'Start' }));
    expect(got[0]!.surah).toBe(surah.surah);
    expect(got[0]!.players.map((p) => p.name)).toEqual(['Yusuf', 'Player 2', 'Yusuf', 'Player 4', 'Player 5', 'Player 6', 'Player 7']);
    expect(setItem).not.toHaveBeenCalled();
    setItem.mockRestore();
  });
});

describe('FAMILY-GAME: the night', () => {
  it('learn round the names, show your hands with 3 2 1 and taps, the climb, then points by name; nothing stored or sent', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const fetch = vi.spyOn(globalThis, 'fetch');
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const players = playersFrom(['Yusuf', 'Aisha', 'Yusuf']);
    routed(<FamilyNight setup={{ players, surah: surah.surah }} load={load} random={seeded()} onAgain={() => undefined} />);
    const entry = knownSurah(surah.surah)!;
    // Learn it together: one ayah each, round the names.
    expect(screen.getByRole('heading', { name: 'Yusuf, read this one aloud' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: entry.explanations.length > 1 ? 'Next ayah' : 'Show your hands' }));
    if (entry.explanations.length > 1) expect(screen.getByRole('heading', { name: 'Aisha, read this one aloud' })).toBeTruthy();
    while (screen.queryByRole('button', { name: 'Next ayah' })) await user.click(screen.getByRole('button', { name: 'Next ayah' }));
    if (screen.queryByRole('button', { name: 'Show your hands' })) await user.click(screen.getByRole('button', { name: 'Show your hands' }));
    // Show your hands: the countdown, then the answer; only tapped names score.
    for (let i = 0; i < 4; i += 1) {
      await user.click(screen.getByRole('button', { name: 'Hands ready? 3, 2, 1' }));
      expect(screen.getByRole('timer').textContent).toBe('3');
      await seconds(4);
      expect(screen.getByText(/^The answer is \d:/)).toBeTruthy();
      if (i === 0) {
        const yusufs = screen.getAllByRole('button', { name: 'Yusuf' });
        expect(yusufs).toHaveLength(2);
        await user.click(yusufs[1]!);
      }
      await user.click(screen.getByRole('button', { name: i < 3 ? 'Next question' : 'On to the climb' }));
    }
    // The climb: a wrong answer on step 1 ends it with nothing.
    expect(screen.getByText(/^The climb · Step 1 of 7/)).toBeTruthy();
    expect((screen.getByRole('button', { name: "That's our final answer" }) as HTMLButtonElement).disabled).toBe(true);
    const asked = screen.getByRole('heading', { level: 2 }).textContent;
    const q = shownSurahs().flatMap((e) => e.questions).find((x) => x.question === asked)!;
    await user.click(screen.getByRole('button', { name: new RegExp(q.wrong[0]!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) }));
    await user.click(screen.getByRole('button', { name: "That's our final answer" }));
    expect(screen.getByText(`The answer is ${q.answer}.`)).toBeTruthy();
    expect(screen.getByText('The climb ends here.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'See how far you climbed' }));
    expect(screen.getByRole('heading', { name: `You learned ${surah.name} together` })).toBeTruthy();
    const rows = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(rows.slice(-3)).toEqual(['Yusuf10', 'Yusuf0', 'Aisha0']);
    expect(document.body.textContent).not.toMatch(/winner|loser|coins|belt/i);
    expect(setItem).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    setItem.mockRestore(); fetch.mockRestore();
  });

  it('the climb\'s helps: once each, and Call another family counts down 60 seconds', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    routed(<FamilyNight setup={{ players: playersFrom(['A', 'B']), surah: surah.surah }} load={load} random={seeded()} onAgain={() => undefined} />);
    while (screen.queryByRole('button', { name: 'Next ayah' })) await user.click(screen.getByRole('button', { name: 'Next ayah' }));
    await user.click(screen.getByRole('button', { name: 'Show your hands' }));
    for (let i = 0; i < 4; i += 1) {
      await user.click(screen.getByRole('button', { name: 'Hands ready? 3, 2, 1' }));
      await seconds(4);
      await user.click(screen.getByRole('button', { name: i < 3 ? 'Next question' : 'On to the climb' }));
    }
    await user.click(screen.getByRole('button', { name: 'Call another family' }));
    expect(screen.getByRole('timer').textContent).toMatch(/60 seconds/);
    await seconds(10);
    expect(screen.getByRole('timer').textContent).toMatch(/50 seconds/);
    await seconds(51);
    expect(screen.queryByRole('timer')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Call another family' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Show the ayah' }));
    expect(screen.queryByRole('button', { name: 'Show the ayah' })).toBeNull();
  });

  it('QUESTION-REPORT: "Something wrong with this question?" on the answer, and a question withdrawn mid-night never comes', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const { setWithdrawnTexts } = await import('../../lib/withdrawnStore');
    routed(<FamilyNight setup={{ players: playersFrom(['A', 'B']), surah: surah.surah }} load={load} random={seeded()} onAgain={() => undefined} />);
    while (screen.queryByRole('button', { name: 'Next ayah' })) await user.click(screen.getByRole('button', { name: 'Next ayah' }));
    await user.click(screen.getByRole('button', { name: 'Show your hands' }));
    await user.click(screen.getByRole('button', { name: 'Hands ready? 3, 2, 1' }));
    await seconds(4);
    expect(screen.getByRole('button', { name: 'Something wrong with this question?' })).toBeTruthy();
    // An admin withdraws the second question while the first is on screen.
    const { questionsFor } = await import('../../lib/familyGame');
    const second = questionsFor(surah.surah, seeded()).hands[1]!.q.question;
    await act(async () => { setWithdrawnTexts(new Set([second])); });
    await user.click(screen.getByRole('button', { name: 'Next question' }));
    expect(screen.getByRole('heading', { level: 2 }).textContent).not.toBe(second);
    await act(async () => { setWithdrawnTexts(new Set()); });
  });

  it('going back asks "End the game?" first; Keep playing stays where they were', async () => {
    const user = userEvent.setup();
    routed(<FamilyGamePage load={load} random={seeded()} />);
    await user.click(screen.getByRole('radio', { name: surah.name }));
    await user.click(screen.getByRole('button', { name: 'Start' }));
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByRole('alertdialog', { name: 'End the game?' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Keep playing' }));
    expect(screen.getByRole('heading', { name: 'Player 1, read this one aloud' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'End game' }));
    await user.click(screen.getByRole('button', { name: 'End the game' }));
    // c846, 2: ended before any question of Show your hands: no points at all.
    expect(screen.queryByText('Tonight’s points')).toBeNull();
    expect(screen.queryByText("Tonight's points")).toBeNull();
    expect(screen.getByRole('heading', { name: `You learned ${surah.name} together` })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Play again' }));
    expect(screen.getByRole('heading', { name: "Who's playing?" })).toBeTruthy();
  });
});
