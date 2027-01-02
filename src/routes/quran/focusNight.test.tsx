// FOCUS-NIGHT (Focus part 1): tonight's recitation and Friday's Al-Kahf over a pretend server, with the build switch on.
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mushafAyah } from '../../lib/quranFocusMetadata';
import { renderApp, TEST_SPACE } from '../../test/renderApp';
import { goWords, listInWords, readingName, type FocusNight, type FocusReading } from '../../lib/focusNight';

const n = (surah: number, ayah: number) => mushafAyah(surah, ayah)!.ordinal;
const r = (id: string, kind: 'night' | 'kahf', from: [number, number], to: [number, number], upto: number | null, read_at: string | null = null): FocusReading =>
  ({ id, kind, from: n(...from), to: n(...to), pages: 3, upto, read_at, marked_at: read_at });

const server = vi.hoisted(() => ({ calls: [] as Array<{ name: string; args: Record<string, unknown> }>, night: null as unknown, notToday: false }));
vi.mock('../../lib/focusNight', async (original) => ({ ...(await original<object>()), focusNightEnabled: true }));
vi.mock('../../lib/quran', async (original) => {
  const real = await original<typeof import('../../lib/quran')>();
  return {
    ...real,
    writeQuran: async (name: string, args: Record<string, unknown>) => {
      server.calls.push({ name, args });
      const night = server.night as FocusNight;
      if (name === 'mark_focus_reading') {
        if (server.notToday) throw new Error('not_today');
        const all = [...night.night, ...(night.kahf ? [night.kahf] : [])];
        const hit = all.find((x) => x.id === args.p_reading)!;
        hit.upto = Number(args.p_upto);
        if (hit.upto === hit.to) hit.read_at = '2027-01-07T21:00:00Z';
        if (night.night.every((x) => x.read_at)) night.night_ticked = true;
        return structuredClone(night);
      }
      if (name === 'set_focus_night') {
        const fresh = (x: FocusReading) => ({ ...x, upto: null, read_at: null, marked_at: null });
        night.night = args.p_night ? (night.night.length ? night.night : sample().night.map(fresh)) : [];
        night.kahf = args.p_kahf ? night.kahf ?? fresh(sample().kahf!) : null;
        return structuredClone(night);
      }
      if (name === 'my_quran_reader') return { progress: null, preferences: null, action: null, actions: [] };
      return structuredClone(night);
    },
  };
});
vi.mock('../../lib/quranReader', async (original) => ({ ...(await original<object>()),
  readerContent: async (path: string) => {
    if (!path.startsWith('/v1/mushaf/')) return [];
    const page = Number(/\/(\d+)/.exec(path.slice(10))![1]);
    // A made-up stand-in for the source's page: every ayah of the readings, with no words of the Qur'an in it.
    const verses = [...Array(30)].flatMap((_, i) => [`67:${i + 1}`, `32:${i + 1}`]).concat(['2:285', '2:286'], [...Array(110)].map((_, i) => `18:${i + 1}`)).map((key) => ({ key, text: 'نص', translation: `Translation of ${key}`, audio: null }));
    return { page, juz: 21, verses };
  } }));
vi.mock('../../lib/quranAyah', async (original) => ({ ...(await original<object>()), useQuranLanguage: () => ({ data: 'en' }) }));

function sample(): FocusNight {
  return {
    day: '2027-01-07', friday: false,
    night: [r('mulk', 'night', [67, 1], [67, 30], n(67, 30), '2027-01-07T20:42:00Z'), r('sajdah', 'night', [32, 1], [32, 30], n(32, 28)), r('baqarah', 'night', [2, 285], [2, 286], null)],
    kahf: r('kahf', 'kahf', [18, 1], [18, 110], null),
    night_action: 'series-night', kahf_action: null, night_action_title: 'Night recitation', kahf_action_title: null,
    night_ticked: false, kahf_ticked: false, actions: [{ series: 'series-night', title: 'Night recitation' }],
    closes_at: '23:00', closed: false, overdue: false,
  };
}
beforeEach(() => { server.calls.length = 0; server.night = sample(); server.notToday = false; });
const marks = () => server.calls.filter((c) => c.name === 'mark_focus_reading').map((c) => c.args.p_upto);

describe('FOCUS-NIGHT: the words', () => {
  it('names each reading with the app\'s surah names, and says where to start or continue', () => {
    const s = sample();
    expect(s.night.map(readingName)).toEqual(['Al-Mulk', 'As-Sajdah', 'The last two ayat of Al-Baqarah']);
    expect(listInWords(s.night)).toBe('Two surahs and two ayat');
    expect(goWords(s.night[1]!)).toBe('Continue at ayah 29');
    expect(goWords(s.night[2]!)).toBe('Start The last two ayat of Al-Baqarah');
    expect(readingName(s.kahf!)).toBe('Al-Kahf');
  });
});

describe('FOCUS-NIGHT: Tonight', () => {
  it('shows what was read and when, the next with where to continue, and what comes later', async () => {
    renderApp('/grow/quran/tonight');
    const list = within(await screen.findByRole('region', { name: "Tonight's recitation" }));
    expect(list.getByText(/^Read at \d{1,2}:42(am|pm) · 30 ayat$/)).toBeTruthy();
    expect(list.getByText('28 of 30 ayat')).toBeTruthy();
    expect(list.getByRole('link', { name: 'Continue at ayah 29' }).getAttribute('href')).toBe('/grow/quran/tonight/sajdah');
    expect(list.getByText('Later')).toBeTruthy();
    expect(screen.getByText(/^Your khatm place stays where it is: these don.t move it\.$/)).toBeTruthy();
  });

  it('one ayah at a time: each "Next ayah" saves how far she read; finishing the list says the action was ticked', async () => {
    const user = userEvent.setup();
    renderApp('/grow/quran/tonight/sajdah');
    expect(await screen.findByText('Ayah 29 of 30')).toBeTruthy();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Next ayah' }).hasAttribute('disabled')).toBe(false));
    await user.click(screen.getByRole('button', { name: 'Next ayah' }));
    expect(marks()).toEqual([n(32, 29)]);
    await user.click(await screen.findByRole('button', { name: 'Finish As-Sajdah' }));
    expect(marks()).toEqual([n(32, 29), n(32, 30)]);
    expect(await screen.findByRole('heading', { name: 'As-Sajdah, finished' })).toBeTruthy();
    // Nothing is ticked yet: one more to read.
    expect(screen.queryByText(/Ticked on Today/)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Next: the last two ayat of Al-Baqarah' }));
    await user.click(await screen.findByRole('button', { name: 'Next ayah' }));
    await user.click(await screen.findByRole('button', { name: 'Finish the last two ayat of Al-Baqarah' }));
    expect(await screen.findByRole('heading', { name: 'Tonight’s recitation, finished' })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe(' Ticked on Today: Night recitation');
  });

  it('never says "Ticked on Today" when the action wasn\'t ticked (after the lock, say)', async () => {
    const s = server.night as FocusNight;
    s.night.forEach((x) => { x.upto = x.to; x.read_at = '2027-01-07T22:30:00Z'; });
    s.closed = true;
    const { unmount } = renderApp('/grow/quran/tonight/baqarah');
    expect(await screen.findByRole('heading', { name: 'Tonight’s recitation, finished' })).toBeTruthy();
    expect(screen.queryByText(/Ticked on Today/)).toBeNull();
    // c538 2: and says why, with the group's own hour; something overdue is said first.
    expect(screen.getByText('Read, but not ticked: today closed at 11pm.')).toBeTruthy();
    unmount();
    s.overdue = true;
    renderApp('/grow/quran/tonight/baqarah');
    expect(await screen.findByText('Read, but not ticked: something from an earlier day is still waiting.')).toBeTruthy();
  });

  it('Al-Kahf opened on another day goes to the Friday page, not "Check your connection" (c538 5)', async () => {
    const user = userEvent.setup();
    server.notToday = true;
    renderApp('/grow/quran/tonight/kahf');
    await user.click(await screen.findByRole('button', { name: 'Next ayah' }));
    expect(await screen.findByText('Al-Kahf is read on Fridays.')).toBeTruthy();
    expect(screen.queryByText(/Check your connection/)).toBeNull();
  });

  it('Al-Kahf waits for Friday, with no button to read it', async () => {
    renderApp('/grow/quran/friday');
    expect(await screen.findByText('Al-Kahf is read on Fridays.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Start|Continue/ })).toBeNull();
  });

  it('the first time there is nothing to set up: Start turns both on, with no action linked, and opens the first ayah', async () => {
    const user = userEvent.setup();
    server.night = { ...sample(), night: [], kahf: null, night_action: null, night_action_title: null };
    const { router } = renderApp('/grow/quran/tonight');
    await user.click(await screen.findByRole('button', { name: 'Start Al-Mulk' }));
    await waitFor(() => expect(server.calls.find((c) => c.name === 'set_focus_night')?.args).toEqual({
      p_space: TEST_SPACE.id, p_night: true, p_kahf: true, p_night_action: null, p_kahf_action: null,
    }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/grow/quran/tonight/mulk'));
    expect(await screen.findByText('Ayah 1 of 30')).toBeTruthy();
  });

  it('an action can be linked afterwards, and isn’t asked about when there are none', async () => {
    const user = userEvent.setup();
    server.night = { ...sample(), night_action: null, night_action_title: null };
    const { unmount } = renderApp('/grow/quran/tonight');
    await user.click(await screen.findByRole('link', { name: 'Tick one of your actions with it, or turn it off' }));
    expect(await screen.findByText("To tick today's action, finish before 11pm.")).toBeTruthy();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Is it one of your actions? Tick it when the list is read' }), 'series-night');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(server.calls.find((c) => c.name === 'set_focus_night')?.args).toMatchObject({ p_night: true, p_night_action: 'series-night' }));
    unmount();
    server.night = { ...sample(), night_action: null, night_action_title: null, actions: [] };
    renderApp('/grow/quran/tonight/settings');
    expect(await screen.findByRole('checkbox', { name: /Al-Kahf on Fridays/ })).toBeTruthy();
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('turned off: back to the Qur’an home, and nothing starts by itself', async () => {
    const user = userEvent.setup();
    const { router } = renderApp('/grow/quran/tonight/settings');
    await user.click(await screen.findByRole('checkbox', { name: /Tonight's recitation/ }));
    await user.click(screen.getByRole('checkbox', { name: /Al-Kahf on Fridays/ }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/grow/quran'));
    expect(server.calls.filter((c) => c.name === 'set_focus_night').map((c) => [c.args.p_night, c.args.p_kahf])).toEqual([[false, false]]);
  });

  it('a swipe to the right goes on and saves, to the left goes back, and neither finishes the last ayah', async () => {
    renderApp('/grow/quran/tonight/sajdah');
    expect(await screen.findByText('Ayah 29 of 30')).toBeTruthy();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Next ayah' }).hasAttribute('disabled')).toBe(false));
    const swipe = (from: number, to: number, down = 0) => {
      const box = screen.getByRole('region', { name: /^As-Sajda.*ayah/ });
      fireEvent(box, Object.assign(new MouseEvent('pointerdown', { bubbles: true, clientX: from, clientY: 200 }), { pointerType: 'touch', isPrimary: true }));
      fireEvent(box, new MouseEvent('pointerup', { bubbles: true, clientX: to, clientY: 200 + down }));
    };
    swipe(300, 100);
    expect(await screen.findByText('Ayah 28 of 30')).toBeTruthy();
    expect(marks()).toEqual([]);
    swipe(100, 300);
    expect(await screen.findByText('Ayah 29 of 30')).toBeTruthy();
    swipe(100, 130);
    swipe(100, 300, 400);
    expect(screen.getByText('Ayah 29 of 30')).toBeTruthy();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Next ayah' }).hasAttribute('disabled')).toBe(false));
    swipe(100, 300);
    expect(await screen.findByText('Ayah 30 of 30')).toBeTruthy();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Finish As-Sajdah' }).hasAttribute('disabled')).toBe(false));
    swipe(100, 300);
    expect(screen.getByRole('button', { name: 'Finish As-Sajdah' })).toBeTruthy();
    expect(marks()).toEqual([n(32, 28), n(32, 29)]);
  });
});

describe('FOCUS-NIGHT: opened one person at a time', () => {
  it.each(['/grow/quran/tonight', '/grow/quran/tonight/settings', '/grow/quran/friday'])('%s goes to the Qur’an home for somebody it isn’t open to', async (at) => {
    server.night = null;
    const { router } = renderApp(at);
    await waitFor(() => expect(router.state.location.pathname).toBe('/grow/quran'));
    expect(screen.queryByText('Before you sleep')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Tonight' })).toBeNull();
  });
});
