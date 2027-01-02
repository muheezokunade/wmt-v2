import { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { entriesOf, placeIn, type AdhkaarSet } from '../../lib/adhkaar';
import type { readerContent } from '../../lib/quranReader';
import { Adhkaar, Everyday } from './Adhkaar';
import { Say } from './Say';

vi.mock('../../lib/quranReader', () => ({ readerContent: () => Promise.reject(new Error('no source here')) }));

const NOW = new Date('2027-01-05T08:00:00');
const morning = entriesOf('morning', false);
/** Made-up words in place of the ayat: `n` words for each. */
const fake = (n: number, name: string) => Array.from({ length: n }, (_, i) => `كلمة${'ا'.repeat(i + 1)}${name}`).join(' ');
const PAGES: Record<string, { key: string; text: string; translation: string }[]> = {
  42: [{ key: '2:255', text: `${fake(50, 'ك')} ٢٥٥`, translation: 'Meaning<sup foot_note="1">1</sup> of 2:255.' }],
  604: [1, 2, 3, 4].map((n) => ({ key: `112:${n}`, text: `${fake(3, 'خ')} ${n}`, translation: `Meaning ${n}.` })),
  490: [{ key: '43:13', text: fake(20, 'ز'), translation: 'Meaning of 13.' }, { key: '43:14', text: fake(4, 'ح'), translation: 'Meaning of 14.' }],
};
const source = vi.fn(async (path: string) => {
  const page = /mushaf\/(\d+)/.exec(path)![1]!;
  if (!PAGES[page]) throw new Error('offline');
  return { page, verses: PAGES[page], surahs: [{ key: '112:1', name: 'x', bismillah: 'بسملة' }] };
});
const load = source as unknown as typeof readerContent;
const none = (() => Promise.reject(new Error('offline'))) as unknown as typeof readerContent;

async function open(set: AdhkaarSet, options: { only?: string; load?: typeof readerContent; now?: () => Date } = {}) {
  const router = createMemoryRouter([
    { path: '/say', element: <Say user="one" set={set} now={() => NOW} live={false} load={load} {...options} /> },
    { path: '*', element: <p>Somewhere else</p> },
  ], { initialEntries: ['/say'] });
  const view = render(<RouterProvider router={router} />);
  await act(async () => { await Promise.resolve(); });
  return { ...view, router };
}
const button = () => screen.getByRole<HTMLButtonElement>('button', { name: /Tap / });
const tap = (wait = 500) => { act(() => { vi.advanceTimersByTime(wait); }); fireEvent.click(button()); };
const title = () => screen.getByRole('heading', { level: 2 }).textContent;
const keep = (counts: Record<string, number>, at: string | null = null) => window.localStorage.setItem('wmt.adhkaar.one',
  JSON.stringify({ morning: { ...placeIn('one', 'morning', NOW), counts, at } }));
const saidAll = (but: string[] = []) => Object.fromEntries(morning.filter((entry) => !but.includes(entry.id)).map((entry) => [entry.id, entry.times]));

beforeEach(() => { vi.useFakeTimers({ now: NOW }); window.scrollTo = vi.fn(); source.mockClear(); });
afterEach(() => { vi.useRealTimers(); window.localStorage.clear(); });

describe('saying one', () => {
  it('counts each tap and goes on by itself at the last one', async () => {
    keep({}, 'morning-11');
    await open('morning');
    expect(title()).toBe(morning[10]!.title);
    expect(button().getAttribute('aria-label')).toBe('Said 0 of 3. Tap each time you say it.');
    tap(); tap();
    expect(button().textContent).toContain('2of 3');
    tap();
    expect(title()).toBe(morning[11]!.title);
    expect(placeIn('one', 'morning', NOW)).toMatchObject({ at: 'morning-12', counts: { 'morning-11': 3 } });
  });

  it('doesn’t count a second tap by accident on the one that has just opened', async () => {
    keep({}, 'morning-5');
    await open('morning');
    tap();
    tap(100);
    expect(title()).toBe(morning[5]!.title);
    expect(placeIn('one', 'morning', NOW).counts).toEqual({ 'morning-5': 1 });
    tap();
    expect(title()).toBe(morning[6]!.title);
  });

  it('keeps the place: opened again, it’s where it was left', async () => {
    keep({}, 'morning-18');
    const first = await open('morning');
    for (let i = 0; i < 42; i += 1) tap();
    first.unmount();
    await open('morning');
    expect(button().textContent).toContain('42of 100');
  });

  it('goes back without losing a count, and Skip counts nothing', async () => {
    keep({}, 'morning-11');
    await open('morning');
    tap();
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    fireEvent.click(screen.getByRole('button', { name: 'Back to the one before' }));
    expect(button().textContent).toContain('1of 3');
    expect(placeIn('one', 'morning', NOW).counts).toEqual({ 'morning-11': 1 });
  });

  it('puts the reader on the new title each time', async () => {
    keep({}, 'morning-5');
    await open('morning');
    tap();
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2 }));
    expect(window.scrollTo).toHaveBeenCalledWith(0, 0);
  });
});

describe('the end of a set', () => {
  it('is done for today when every one was said', async () => {
    keep(saidAll(['morning-19']), 'morning-19');
    await open('morning');
    for (let i = 0; i < 100; i += 1) tap();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toContain('Morning adhkaar, done');
    expect(screen.getByText('May Allaah accept it from you.')).toBeTruthy();
  });

  it('says gently how many are left, and opens the first of them', async () => {
    keep(saidAll(['morning-6', 'morning-19']), 'morning-19');
    await open('morning');
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toContain('17 of 19 said');
    expect(screen.getByText('2 left for later.')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/skipped|missed|done/i);
    fireEvent.click(screen.getByRole('button', { name: 'Say them now' }));
    expect(title()).toBe(morning[5]!.title);
  });

  it('said again on the same day, starts from the first with nothing counted', async () => {
    keep(saidAll());
    await open('morning');
    expect(title()).toBe(morning[0]!.title);
    expect(button().textContent).toContain('0of 1');
  });

  it('is still there when WMT opens around it as the connection comes back; a new page starts again', async () => {
    for (const [set, last, total] of [['morning', 'morning-19', 100], ['salah', 'salah-13', 1]] as const) {
      const entries = entriesOf(set, false);
      const counts = Object.fromEntries(entries.filter((entry) => entry.id !== last).map((entry) => [entry.id, entry.times]));
      window.localStorage.setItem('wmt.adhkaar.one', JSON.stringify({ [set]: { ...placeIn('one', set, NOW), counts, at: last } }));
      let swap = () => {};
      function Page() {
        const [screenNumber, next] = useState(0);
        swap = () => next(1);
        return <Say key={screenNumber} user="one" set={set} now={() => NOW} live={false} load={load} />;
      }
      const router = createMemoryRouter([{ path: '/say', element: <Page /> }, { path: '*', element: <p>Somewhere else</p> }], { initialEntries: ['/say'] });
      const view = render(<RouterProvider router={router} />);
      await act(async () => { await Promise.resolve(); });
      for (let i = 0; i < total; i += 1) tap();
      const done = () => screen.queryByRole('heading', { level: 1, name: /, done$/ });
      expect(done(), set).toBeTruthy();
      act(() => swap());
      expect(done(), set).toBeTruthy();
      await act(async () => { await router.navigate('/elsewhere'); });
      await act(async () => { await router.navigate('/say'); });
      expect(done(), set).toBeNull();
      expect(title(), set).toBe(entries[0]!.title);
      view.unmount();
    }
  });

  it('with some left, that screen stays too, and “Say them now” leaves it', async () => {
    keep(saidAll(['morning-6', 'morning-19']), 'morning-19');
    const view = await open('morning');
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(view.router.state.location.state).toEqual({ ended: true });
    fireEvent.click(screen.getByRole('button', { name: 'Say them now' }));
    expect(view.router.state.location.state).toBeNull();
    expect(title()).toBe(morning[5]!.title);
  });
});

describe('the ayat', () => {
  it('come from our own source with their number, meaning and bismillah, without footnotes', async () => {
    const { container } = await open('morning');
    expect(container.textContent).toContain('﴿٢٥٥﴾');
    expect(container.textContent).not.toMatch(/٢٥٥ ﴿/);
    expect(container.textContent).toContain('Meaning of 2:255.');
    expect(container.textContent).toContain('Qur’an · Al-Baqarah 2:255');
    tap();
    expect(container.textContent).toContain('بسملة');
    expect(container.textContent).toContain('Qur’an · Al-Ikhlas 112:1–4');
  });

  it('are kept on the phone for a week, and work with no connection', async () => {
    (await open('morning')).unmount();
    vi.setSystemTime(new Date(NOW.getTime() + 6 * 86_400_000));
    const later = await open('morning', { load: none });
    expect(later.container.textContent).toContain('﴿٢٥٥﴾');
    later.unmount();
    vi.setSystemTime(new Date(NOW.getTime() + 7 * 86_400_000));
    await open('morning', { load: none });
    expect(screen.getByRole('status').textContent).toContain('isn’t on this phone yet');
  });

  it('are asked for again only when over a day old, and a page that fails takes nothing away', async () => {
    (await open('morning')).unmount();
    // Page 604 here has only 112, so what's missing is asked for again, and 42 isn't.
    source.mockClear();
    (await open('morning')).unmount();
    expect(source.mock.calls.some(([path]) => path.includes('/42?'))).toBe(false);
    vi.setSystemTime(new Date(NOW.getTime() + 2 * 86_400_000));
    const { container } = await open('morning', { load: none });
    expect(container.textContent).toContain('﴿٢٥٥﴾');
  });

  it('missing, say so: it can’t be counted, only passed over', async () => {
    await open('morning', { load: none });
    expect(screen.getByRole('status').textContent).toContain('This one is from the Qur’an and isn’t on this phone yet. It opens when you’re online. You can skip it for now.');
    expect(button().disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(title()).toBe(morning[4]!.title);
    expect(button().disabled).toBe(false);
  });

  it('come when the connection is back', async () => {
    let online = false;
    const later = ((path: string) => (online ? source(path) : Promise.reject(new Error('offline')))) as unknown as typeof readerContent;
    const { container } = await open('morning', { load: later });
    expect(button().disabled).toBe(true);
    online = true;
    await act(async () => { window.dispatchEvent(new Event('online')); await Promise.resolve(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(container.textContent).toContain('﴿٢٥٥﴾');
  });
});

describe('a du’a with an ayah inside', () => {
  it('is filled with just those words, and shows the ayah’s own meaning in full between its own', async () => {
    const { container } = await open('everyday', { only: 'everyday-22' });
    const arabic = container.querySelector('p[lang="ar"]')!.textContent!;
    const words = PAGES[490]![0]!.text.split(' ');
    expect(arabic).toContain(words.slice(11).join(' ') + ' ' + PAGES[490]![1]!.text);
    expect(arabic).not.toContain(words[10]! + ' ');
    expect(container.textContent).toMatch(/All praise is to Allah\..*Meaning of 13\. Meaning of 14\..*Az-Zukhruf 43:13–14.*Glory be to You/);
    expect(container.textContent).not.toMatch(/[{}]/);
  });

  it('never shows with a hole in it: no ayah, or not the words we expect, and the whole du’a waits', async () => {
    const first = await open('everyday', { only: 'everyday-22', load: none });
    expect(first.container.querySelector('p[lang="ar"]')).toBeNull();
    expect(screen.getByRole('status').textContent).toContain('This one has an ayah in it that isn’t on this phone yet.');
    expect(first.container.textContent).not.toContain('In the name of Allah');
    first.unmount();
    const short = (async () => ({ verses: [{ ...PAGES[490]![0]!, text: fake(19, 'ز') }, PAGES[490]![1]!] })) as unknown as typeof readerContent;
    const second = await open('everyday', { only: 'everyday-22', load: short });
    expect(second.container.querySelector('p[lang="ar"]')).toBeNull();
    expect(button().disabled).toBe(true);
  });
});

describe('Grow, Adhkaar', () => {
  const tab = (now: Date, live = false) => render(<RouterProvider router={createMemoryRouter([{ path: '*', element: <Adhkaar user="one" now={now} live={live} load={none} /> }])} />);
  it('opens on the set for the time of day, with the others below', async () => {
    keep({ 'morning-5': 1 }, 'morning-6');
    const view = tab(NOW);
    expect(view.container.textContent).toContain('Morning adhkaar1 of 19');
    expect(screen.getByRole('button', { name: 'Carry on' })).toBeTruthy();
    expect(screen.getAllByRole('button').map((item) => item.textContent)).toEqual(['Carry on', 'Evening adhkaar19 adhkaar', 'After Salah13 adhkaar', 'Everyday du’asEating, leaving home, travel, sleep']);
    view.unmount();
    expect(tab(new Date('2027-01-05T16:00:00')).container.textContent).toContain('Evening adhkaar0 of 19');
  });
  it('says when it’s finished for today', () => {
    keep(saidAll());
    tab(NOW);
    expect(screen.getByText('Done for today')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Say them again' })).toBeTruthy();
  });
  it('stays finished while they’re said again, which counts on its own', async () => {
    keep(saidAll(['morning-19']), 'morning-19');
    const first = await open('morning');
    for (let i = 0; i < 100; i += 1) tap();
    first.unmount();
    const second = await open('morning');
    for (let i = 0; i < 4; i += 1) fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    tap();
    expect(placeIn('one', 'morning', NOW).counts).toEqual({ 'morning-5': 1 });
    second.unmount();
    const again = tab(NOW);
    expect(again.container.textContent).toContain('Morning adhkaar19 of 19');
    expect(screen.getByText('Done for today')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Carry on' })).toBeTruthy();
    again.unmount();
    expect(tab(new Date('2027-01-05T16:00:00')).container.textContent).not.toContain('1 of 19 said');
  });
  it('on the live app shows nothing that hasn’t been checked', () => {
    const checked = entriesOf('morning', true).length + entriesOf('salah', true).length + entriesOf('everyday', true).length;
    const { container } = tab(NOW, true);
    if (!checked) expect(container.textContent).toBe('The adhkaar aren’t here yet.');
    expect(container.textContent).not.toContain('19');
  });
  it('lists everyday du’as by title, under the counter', () => {
    render(<RouterProvider router={createMemoryRouter([{ path: '*', element: <Everyday user="amina" base="/x" live={false} /> }])} />);
    expect(screen.getAllByRole('button')).toHaveLength(39);
  });
});
