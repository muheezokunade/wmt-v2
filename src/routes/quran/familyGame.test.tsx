// FAMILY-GAME (Reviewer #830 23:05): the set-up screen.
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { shownSurahs } from '../../lib/knowASurah';
import { FamilySetup, type GameSetup } from './FamilyGame';

afterEach(cleanup);

describe('FAMILY-GAME: setting up', () => {
  it('two teams to start; typed names or "Team N"; one surah; ten questions; nothing stored', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const got: GameSetup[] = [];
    const user = userEvent.setup();
    render(<MemoryRouter><FamilySetup onStart={(g) => got.push(g)} /></MemoryRouter>);
    expect(screen.getAllByRole('textbox')).toHaveLength(2);
    await user.click(screen.getByRole('radio', { name: '3 teams' }));
    await user.type(screen.getByRole('textbox', { name: "Team 2's name" }), 'Grandma');
    const one = shownSurahs().find((e) => e.questions.length >= 5)!;
    await user.click(screen.getByRole('button', { name: one.name }));
    await user.click(screen.getByRole('radio', { name: '5' }));
    await user.click(screen.getByRole('button', { name: 'Start' }));
    expect(got[0]!.teams).toEqual(['Team 1', 'Grandma', 'Team 3']);
    expect(got[0]!.questions).toHaveLength(5);
    expect(got[0]!.questions.every((x) => x.entry.surah === one.surah)).toBe(true);
    expect(setItem).not.toHaveBeenCalled();
    setItem.mockRestore();
  });

  it('with no surah chosen, Start waits', async () => {
    const user = userEvent.setup();
    render(<MemoryRouter><FamilySetup onStart={() => undefined} /></MemoryRouter>);
    const one = shownSurahs()[0]!;
    await user.click(screen.getByRole('button', { name: one.name }));
    await user.click(screen.getByRole('button', { name: one.name }));
    expect((screen.getByRole('button', { name: 'Start' }) as HTMLButtonElement).disabled).toBe(true);
  });
});
