// FOCUS-CHALLENGES (Focus part 2): Qur'an challenges over a pretend server, with the build switch on.
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mushafAyah } from '../../lib/quranFocusMetadata';
import { renderApp } from '../../test/renderApp';
import {
  choiceLine, dayCapsule, dayRange, partName, startsOn, type ChallengeDay, type MyChallenge, type QuranChallenges,
} from '../../lib/focusChallenges';

const n = (surah: number, ayah: number) => mushafAyah(surah, ayah)!.ordinal;
const server = vi.hoisted(() => ({ calls: [] as Array<{ name: string; args: Record<string, unknown> }>, data: null as unknown }));
vi.mock('../../lib/focusChallenges', async (original) => ({ ...(await original<object>()), focusChallengesEnabled: true }));
vi.mock('../../lib/quran', async (original) => {
  const real = await original<typeof import('../../lib/quran')>();
  return {
    ...real,
    writeQuran: async (name: string, args: Record<string, unknown>) => {
      server.calls.push({ name, args });
      const data = server.data as QuranChallenges;
      if (name === 'say_quran_salaam') return 'sent';
      if (name === 'mark_quran_challenge') {
        const ch = data.mine[0]!;
        ch.upto = Number(args.p_upto);
        ch.today!.upto = ch.upto;
      }
      if (name === 'my_quran_reader') return { progress: null, preferences: null, action: null, actions: [] };
      return structuredClone(data);
    },
  };
});
vi.mock('../../lib/quranReader', async (original) => ({ ...(await original<object>()),
  readerContent: async (path: string) => {
    if (!path.startsWith('/v1/mushaf/')) return [];
    const page = Number(/\/(\d+)/.exec(path.slice(10))![1]);
    // A made-up stand-in for the source's page, with no words of the Qur'an in it.
    const verses = [...Array(60)].map((_, i) => ({ key: `2:${146 + i}`, text: 'نص', translation: `Translation of 2:${146 + i}`, audio: null }));
    return { page, juz: 2, verses };
  } }));
vi.mock('../../lib/quranAyah', async (original) => ({ ...(await original<object>()), useQuranLanguage: () => ({ data: 'en' }) }));

const day = (d: string, num: number | null, state: ChallengeDay['state']): ChallengeDay => ({ day: d, n: num, state, from: null, to: null });
function mine(over: Partial<MyChallenge> = {}): MyChallenge {
  return {
    id: 'baqarah', slug: 'al-baqarah', name: 'Al-Baqarah', shape: 'split', with: 'buddy', family: null,
    from: n(2, 1), to: n(2, 286), days: 7, starts_on: '2027-01-11', ends_on: '2027-01-17', day_no: 4, upto: n(2, 157), finished_on: null,
    today: { part: 4, from: n(2, 146), to: n(2, 186), pages: 6, upto: n(2, 157) },
    timeline: [day('2027-01-11', 1, 'done'), day('2027-01-12', 2, 'done'), day('2027-01-13', 3, 'done'), day('2027-01-14', 4, 'today'), day('2027-01-15', 5, 'later')],
    people: [{ id: 'bilal', name: 'Bilal' }], can_salaam: true,
    ...over,
  };
}
function sample(over: Partial<QuranChallenges> = {}): QuranChallenges {
  return {
    day: '2027-01-14',
    choices: [
      { id: 'c1', slug: 'al-baqarah', name: 'Al-Baqarah', line: null, shape: 'split', days: 7, pages: 48, ayat: 286 },
      { id: 'c3', slug: 'juz-amma', name: 'Juz Amma', line: null, shape: 'split', days: 30, pages: 23, ayat: 564 },
    ],
    mine: [], invitations: [], buddy: 'Bilal', family: 'Falah', ...over,
  };
}
beforeEach(() => { server.calls.length = 0; server.data = sample(); });

describe('FOCUS-CHALLENGES: the words', () => {
  it('says a challenge\'s line from its pages, its days without a streak, and its dates', () => {
    expect(choiceLine({ line: null, pages: 48, days: 7 })).toBe('About 7 pages a day');
    expect(choiceLine({ line: null, pages: 23, days: 30 })).toBe('Less than a page a day');
    expect(choiceLine({ line: 'Before you sleep, 30 ayat', pages: 3, days: 7 })).toBe('Before you sleep, 30 ayat');
    expect(partName(n(2, 146), n(2, 186))).toBe('Ayat 146 to 186');
    expect(partName(n(67, 1), n(67, 30))).toBe('Al-Mulk');
    expect(dayCapsule({ day_no: 9, days: 7 })).toBe('Day 7 of 7');
    expect(dayCapsule({ day_no: null, days: 7 })).toBeNull();
    expect(startsOn('2027-01-14', true)).toBe('2027-01-14');
    expect(startsOn('2027-01-14', false)).toBe('2027-01-18');
    expect(startsOn('2027-01-18', false)).toBe('2027-01-25');
    expect(dayRange('2027-01-11', '2027-01-17')).toBe('Monday 11 to Sunday 17 January');
  });
});

describe('FOCUS-CHALLENGES: the screens', () => {
  it('choose one, then who it\'s with in a sheet: with her buddy it starts on the coming Monday', async () => {
    const user = userEvent.setup();
    renderApp('/grow/quran/challenges');
    await user.click(await screen.findByRole('button', { name: /Al-Baqarah.*About 7 pages a day.*7 days/ }));
    const sheet = await screen.findByRole('dialog', { name: 'Al-Baqarah' });
    expect(within(sheet).getByRole('button', { name: 'Start today' })).toBeTruthy();
    await user.click(within(sheet).getByRole('radio', { name: /With Bilal/ }));
    expect(within(sheet).getByText(/Bilal gets an invitation/)).toBeTruthy();
    await user.click(within(sheet).getByRole('button', { name: 'Start on Monday 18 January' }));
    await waitFor(() => expect(server.calls.find((c) => c.name === 'start_quran_challenge')?.args).toMatchObject({ p_challenge: 'c1', p_with: 'buddy' }));
  });

  it('with no buddy or family, only "Just me" is offered', async () => {
    const user = userEvent.setup();
    server.data = sample({ buddy: null, family: null });
    renderApp('/grow/quran/challenges');
    await user.click(await screen.findByRole('button', { name: /Juz Amma/ }));
    expect(within(await screen.findByRole('dialog')).getAllByRole('radio').map((r) => r.textContent)).toEqual(['Just me']);
  });

  it('a buddy who hasn\'t read has nothing in its place; once he has, "Finished today"', async () => {
    server.data = sample({ mine: [mine()] });
    const { unmount } = renderApp('/grow/quran/challenges/baqarah');
    expect(await screen.findByText('Day 4 of 7')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Continue at ayah 158' })).toBeTruthy();
    expect(screen.queryByText(/Finished today|not yet|waiting/i)).toBeNull();
    unmount();
    server.data = sample({ mine: [mine({ people: [{ id: 'bilal', name: 'Bilal', finished_today: true }] })] });
    renderApp('/grow/quran/challenges/baqarah');
    expect(await screen.findByText('Finished today')).toBeTruthy();
  });

  it('a buddy who hasn\'t said yes shows "Invited" (the same after a no), with no Say salaam while nobody reads with her', async () => {
    server.data = sample({ mine: [mine({ people: [{ id: 'bilal', name: 'Bilal', invited: true }], can_salaam: false })] });
    renderApp('/grow/quran/challenges/baqarah');
    const withYou = await screen.findByRole('region', { name: 'With you' });
    expect(within(withYou).getByText('Invited')).toBeTruthy();
    expect(within(withYou).queryByRole('button', { name: /Say salaam/ })).toBeNull();
  });

  it('a family shows who has finished, and never a count of who hasn\'t; Say salaam sends once', async () => {
    const user = userEvent.setup();
    server.data = sample({ mine: [mine({ with: 'family', family: 'Falah', people: [{ id: 'aisha', name: 'Aisha', finished_today: true }] })] });
    renderApp('/grow/quran/challenges/baqarah');
    const finished = await screen.findByRole('region', { name: 'Finished today' });
    expect(within(finished).getByText('Aisha')).toBeTruthy();
    expect(finished.textContent).not.toMatch(/\d+ of \d+|hasn|yet/);
    await user.click(within(finished).getByRole('button', { name: 'Say salaam to Falah' }));
    expect((await screen.findByRole('status')).textContent).toContain('Salaam sent.');
  });

  it('a day that waited has no number, and only she is told', async () => {
    server.data = sample({ mine: [mine({ day_no: 3, timeline: [day('2027-01-11', 1, 'done'), day('2027-01-12', 2, 'done'), day('2027-01-13', null, 'waited'), day('2027-01-14', 3, 'today')] })] });
    renderApp('/grow/quran/challenges/baqarah');
    const note = await screen.findByRole('region', { name: 'Only you see this' });
    expect(note.textContent).toContain('Wednesday waited for you');
    expect(note.textContent).toContain('Its part is today’s, and you finish a day later. Only you see this: Bilal sees nothing about it.');
    expect(screen.getByText('Day 3 of 7')).toBeTruthy();
  });

  it('reads today\'s part one ayah at a time, saving how far she read', async () => {
    const user = userEvent.setup();
    server.data = sample({ mine: [mine()] });
    renderApp('/grow/quran/challenges/baqarah/read');
    await user.click(await screen.findByRole('button', { name: 'Next ayah' }));
    await waitFor(() => expect(server.calls.filter((c) => c.name === 'mark_quran_challenge').map((c) => c.args.p_upto)).toEqual([n(2, 158)]));
  });

  it('an invitation can be said yes to, and a no tells nobody', async () => {
    const user = userEvent.setup();
    server.data = sample({ invitations: [{ id: 'inv', name: 'Al-Baqarah', with: 'buddy', days: 7, starts_on: '2027-01-18', from_name: 'Bilal', family: null }] });
    renderApp('/grow/quran/challenges/inv');
    expect(await screen.findByRole('heading', { name: 'Bilal invited you to Al-Baqarah' })).toBeTruthy();
    expect(screen.getByText('If you say no, nobody is told.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Say yes' }));
    await waitFor(() => expect(server.calls.find((c) => c.name === 'answer_quran_challenge')?.args).toMatchObject({ p_reading: 'inv', p_yes: true }));
  });

  it('finished: who finished too, what next, and the khatm place left where it was', async () => {
    server.data = sample({ mine: [mine({ finished_on: '2027-01-17', today: null, people: [{ id: 'bilal', name: 'Bilal', finished_on: '2027-01-16' }] })] });
    renderApp('/grow/quran/challenges/baqarah');
    expect(await screen.findByRole('img', { name: 'Al-Baqarah, finished. Monday 11 to Sunday 17 January' })).toBeTruthy();
    expect(screen.getByText('Bilal finished too')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Say salaam' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Choose another challenge' })).toBeTruthy();
    expect(screen.getByText('Your khatm place is where you left it.')).toBeTruthy();
  });
});
