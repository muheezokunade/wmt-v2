// FAMILY-GAME, "Family Qur'an night" (Reviewer #830 08:01): who's playing and tonight's surah.
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { shownSurahs } from '../../lib/knowASurah';
import { FamilySetup, type GameSetup } from './FamilyGame';

afterEach(cleanup);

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
    await user.click(screen.getByRole('button', { name: 'Take out player 8' }));
    await user.type(screen.getByRole('textbox', { name: "Player 1's name" }), 'Yusuf');
    await user.type(screen.getByRole('textbox', { name: "Player 3's name" }), 'Yusuf');
    expect((screen.getByRole('button', { name: 'Start' }) as HTMLButtonElement).disabled).toBe(true);
    const one = shownSurahs()[0]!;
    await user.click(screen.getByRole('radio', { name: one.name }));
    await user.click(screen.getByRole('button', { name: 'Start' }));
    expect(got[0]!.surah).toBe(one.surah);
    expect(got[0]!.players.map((p) => p.name)).toEqual(['Yusuf', 'Player 2', 'Yusuf', 'Player 4', 'Player 5', 'Player 6', 'Player 7']);
    expect(new Set(got[0]!.players.map((p) => p.id)).size).toBe(7);
    expect(setItem).not.toHaveBeenCalled();
    setItem.mockRestore();
  });
});
