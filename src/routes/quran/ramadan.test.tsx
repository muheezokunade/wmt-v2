// RAMADAN: the screens over a pretend server, with the build switch on. Made-up members of a made-up family.
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderApp } from '../../test/renderApp';
import { juzRead, juzSpan, tonight, type FamilyKhatm, type RamadanState } from '../../lib/ramadan';

const server = vi.hoisted(() => ({ calls: [] as Array<{ name: string; args: Record<string, unknown> }>, data: null as unknown, fail: '' }));
vi.mock('../../lib/ramadan', async (original) => ({ ...(await original<object>()), ramadanEnabled: true }));
vi.mock('../../lib/quran', async (original) => {
  const real = await original<typeof import('../../lib/quran')>();
  return {
    ...real,
    writeQuran: async (name: string, args: Record<string, unknown>) => {
      server.calls.push({ name, args });
      if (server.fail && name === server.fail) throw new Error(server.fail === 'take_juz' ? 'juz_taken' : 'failed');
      return structuredClone(server.data);
    },
  };
});

const plusDays = (day: string, n: number) => { const t = new Date(`${day}T12:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const juz30 = (over: Partial<Record<number, Partial<FamilyKhatm['juz'][number]>>> = {}) =>
  Array.from({ length: 30 }, (_, i) => ({ juz: i + 1, state: 'open' as const, ...over[i + 1] }));
function state(khatm: Partial<FamilyKhatm> | null, day = '2027-01-07', dayNo: number | null = null): RamadanState {
  return {
    day,
    ramadan: { year: 1448, starts_on: '2027-02-08', ends_on: '2027-03-08', days_to_go: dayNo ? 0 : 32, day_no: dayNo, taking_open: day >= '2027-02-01' },
    family: 'Falah',
    khatm: khatm ? { id: 'k1', family: 'Falah', finished: 0, juz: juz30(), mine: null, finished_by_me: [], together: null, ...khatm } : null,
    nights: Array.from({ length: 9 }, (_, i) => ({ night: 21 + i, evening_of: plusDays('2027-02-27', i), odd: (21 + i) % 2 === 1 })),
    plan: { day, page: 134, left: 471, ramadan: { year: 1448, starts_on: '2027-02-08', ends_on: '2027-03-08', days: 29, started: false }, plan: null, action_title: null },
  };
}
beforeEach(() => { server.calls.length = 0; server.fail = ''; server.data = state(null); });

describe('RAMADAN: the words', () => {
  it('cuts a juz by the Mushaf\'s own pages, and carries on after the last page read', () => {
    expect(juzSpan(1)).toEqual({ from: 1, to: 21, pages: 21 });
    expect(juzSpan(30)).toEqual({ from: 582, to: 604, pages: 23 });
    expect(Array.from({ length: 30 }, (_, i) => juzSpan(i + 1).pages).reduce((a, b) => a + b, 0)).toBe(604);
    expect(juzRead({ from: 42, to: 61, upto: 41 })).toEqual({ read: 0, at: 42 });
    expect(juzRead({ from: 42, to: 61, upto: 47 })).toEqual({ read: 6, at: 48 });
    expect(juzRead({ from: 42, to: 61, upto: 61 })).toEqual({ read: 20, at: 61 });
  });
  it('knows tonight by the evening it begins', () => {
    expect(tonight(state(null).nights, '2027-02-27')?.night).toBe(21);
    expect(tonight(state(null).nights, '2027-02-26')).toBeNull();
  });
});

describe('RAMADAN: the screens', () => {
  it('counts down, offers a plan from their page, and says the khatm opens 7 days before', async () => {
    renderApp('/grow/quran/ramadan');
    expect(await screen.findByRole('img', { name: /32 days to Ramadan\. Expected Monday 8 February, if the moon is seen/ })).toBeTruthy();
    expect(screen.getByText('From page 134 · about 17 pages a day')).toBeTruthy();
    expect(screen.getByText('It opens Monday 1 February, 7 days before Ramadan.')).toBeTruthy();
  });

  it('starts the family khatm once it opens', async () => {
    const user = userEvent.setup();
    server.data = state(null, '2027-02-01');
    renderApp('/grow/quran/ramadan');
    await user.click(await screen.findByRole('button', { name: 'Open the family khatm' }));
    expect(server.calls.some((c) => c.name === 'start_family_khatm')).toBe(true);
  });

  it('shows the 30 with names only on finished juz, and takes an open one', async () => {
    const user = userEvent.setup();
    server.data = state({ finished: 1, juz: juz30({ 1: { state: 'finished', name: 'Khadija' }, 2: { state: 'reading' } }) }, '2027-02-10', 3);
    renderApp('/grow/quran/ramadan/khatm');
    const list = await screen.findByRole('list', { name: 'All 30 juz' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(30);
    expect(within(list).getByText('Finished by Khadija')).toBeTruthy();
    expect(within(list).getByText('Being read')).toBeTruthy();
    expect(list.textContent).not.toMatch(/Bilal|Aisha/);
    await user.click(within(list).getByRole('link', { name: 'Juz 3, open: take it' }));
    expect(await screen.findByRole('dialog', { name: 'Juz 3' })).toBeTruthy();
    expect(screen.getByText('Pages 42 to 61 · 20 pages')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Take juz 3' }));
    expect(server.calls.find((c) => c.name === 'take_juz')?.args).toMatchObject({ p_reading: 'k1', p_juz: 3 });
  });

  it('says plainly when someone took it first', async () => {
    const user = userEvent.setup();
    server.data = state({}, '2027-02-10', 3);
    server.fail = 'take_juz';
    renderApp('/grow/quran/ramadan/khatm/5');
    await user.click(await screen.findByRole('button', { name: 'Take juz 5' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Someone in your family has just taken that juz. Choose another.');
  });

  it('shows their juz and how far they have read, and only they see it open again', async () => {
    server.data = state({ mine: { juz: 3, from: 42, to: 61, upto: 47, freed: false, can_take_back: false }, juz: juz30({ 3: { state: 'reading' } }) }, '2027-02-10', 3);
    const { unmount } = renderApp('/grow/quran/ramadan/juz');
    expect(await screen.findByText(/20 pages · 6 read/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Continue at page 48' })).toBeTruthy();
    expect(screen.getByText("Reading your juz doesn't move your own khatm place.")).toBeTruthy();
    unmount();
    server.data = state({ mine: { juz: 3, from: 42, to: 61, upto: 47, freed: true, can_take_back: true } }, '2027-02-12', 5);
    renderApp('/grow/quran/ramadan/juz');
    expect(await screen.findByText('This juz is open again')).toBeTruthy();
    expect(screen.getByText(/What you read is kept: 6 of 20 pages\. Take it back to carry on, if nobody else has\. Only you see this\./)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Take it back' })).toBeTruthy();
  });

  it('marks the nights, the odd ones too, and carries on with their juz after tonight\'s recitation', async () => {
    server.data = state({ mine: { juz: 22, from: 422, to: 441, upto: 425, freed: false, can_take_back: false } }, '2027-03-01', 22);
    renderApp('/grow/quran/ramadan/nights');
    expect(await screen.findByText('Night 23')).toBeTruthy();
    expect(screen.getByText("Tonight's recitation")).toBeTruthy();
    expect(screen.getByText('Juz 22 with Falah · pages 426 to 441')).toBeTruthy();
    expect(screen.getAllByRole('img', { name: 'an odd night' })).toHaveLength(5);
    expect(screen.getByText('If you miss a night, carry on with the next one.')).toBeTruthy();
  });

  it('finished together: names in alphabetical order, with "You", and no counts', async () => {
    server.data = state({ finished: 30, finished_by_me: [4], together: ['Umar', 'aisha', 'Khadija'] }, '2027-03-05', 26);
    renderApp('/grow/quran/ramadan/together');
    expect(await screen.findByRole('img', { name: /The Qur'an, finished together\. Falah · all 30 juz/ })).toBeTruthy();
    const people = screen.getByRole('region', { name: 'Read by' });
    expect([...people.querySelectorAll('p')].slice(1).map((p) => p.textContent)).toEqual(['aisha', 'Khadija', 'Umar', 'You']);
    expect(people.textContent).not.toMatch(/\d/);
  });
});
