import { readFileSync, readdirSync } from 'node:fs';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// The source's three marks of open tanween, each on a bare letter: no ayah is written here.
const SENT = 'ب\u0657 ت\u065e ث\u0656';
const AMIRI = 'ب\u08f0 ت\u08f1 ث\u08f2';
const page = { page: 1, juz: 1, verses: [{ key: '1:1', text: SENT, audio: null }],
  lines: [SENT.split(' ').map((text) => ({ key: '1:1', glyph: '&#xFB51;', text }))] };

vi.mock('../../lib/quranReader', async (original) => ({ ...(await original<object>()), readerContent: vi.fn(async () => page) }));
const { forAmiri, hafsIn, quranText } = await import('../../lib/quranFont');
const { defaultReaderSettings } = await import('../../lib/quranReader');
const { ReaderText } = await import('./ReaderText');
const { Memorise } = await import('./Memorise');
const { AyahSheet } = await import('./AyahSheet');

/** The page's fonts, with the Mushaf's own still on its way. */
type Face = { family: string; status: string; loaded: Promise<unknown> };
let arrive: () => void; let fail: () => void; let forget: () => void; let done: () => void;
const listening = new Set<() => void>();
beforeEach(() => {
  const face: Face = { family: '"Quran Foundation Hafs"', status: 'loading', loaded: Promise.resolve() };
  face.loaded = new Promise((resolve, reject) => {
    arrive = () => { face.status = 'loaded'; resolve(face); };
    fail = () => { face.status = 'error'; reject(new Error('network')); };
    // What a new stylesheet does in Chromium: for an instant the font counts as new, and then the page says it's done loading.
    forget = () => { face.status = 'unloaded'; };
    done = () => { face.status = 'loaded'; listening.forEach((heard) => heard()); };
  });
  const faces = [{ family: 'Amiri', status: 'loaded', loaded: Promise.resolve() }, face];
  Object.defineProperty(document, 'fonts', { configurable: true, value: {
    add: vi.fn(), ready: Promise.resolve(), load: () => Promise.resolve([]), check: () => false, forEach: (each: (face: Face) => void) => faces.forEach(each),
    addEventListener: (kind: string, heard: () => void) => { if (kind === 'loadingdone') listening.add(heard); }, removeEventListener: (_: string, heard: () => void) => { listening.delete(heard); },
  } });
  // The printed page's own glyph font never comes, so the page stays text.
  vi.stubGlobal('FontFace', class { load() { return new Promise(() => undefined); } });
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); Reflect.deleteProperty(document, 'fonts'); });
const settled = (what: () => void) => act(async () => { what(); await Promise.resolve(); });
const shown = (at: Element | null | undefined) => at?.textContent?.trim().replace(/\s+/g, ' ');

it('gives each mark its standard name, and touches nothing else', () => {
  expect(forAmiri(SENT)).toBe(AMIRI);
  const rest = 'بً بٌ بٍ بَّ بۡ بٰ ۞ ١٢ a';
  expect(forAmiri(rest)).toBe(rest);
});

it('follows the font that draws: the text as it came once the Mushaf’s is in, or where a browser can’t say', async () => {
  expect(hafsIn()).toBe(false);
  expect(quranText(SENT)).toBe(AMIRI);
  arrive();
  expect(quranText(SENT)).toBe(SENT);
  Reflect.deleteProperty(document, 'fonts');
  expect(quranText(SENT)).toBe(SENT);
});

it.each(['printed page', 'running text', 'ayah by ayah'])('the reader, %s: Amiri’s marks until the Mushaf’s font is in', async (kind) => {
  const data = kind === 'printed page' ? page : { ...page, lines: undefined };
  const settings = { ...defaultReaderSettings, script: 'uthmani' as const, mode: kind === 'ayah by ayah' ? 'verse' as const : 'mushaf' as const };
  const view = render(<ReaderText data={data as never} settings={settings} playing={null} />);
  const text = () => {
    const line = view.container.querySelector('[data-line]');
    return line ? [...line.children].map((word) => word.textContent!.trim()).join(' ') : shown(view.container.querySelector('[data-script="uthmani"]'));
  };
  expect(text()).toBe(AMIRI);
  await settled(arrive);
  expect(text()).toBe(SENT);
});

it('drawn again in the instant the font counts as new: the text as it came is back by itself, and nothing goes on listening', async () => {
  const reader = () => <ReaderText data={{ ...page, lines: undefined } as never} settings={{ ...defaultReaderSettings, script: 'uthmani' }} playing={null} />;
  const view = render(reader());
  const text = () => shown(view.container.querySelector('[data-script="uthmani"]'));
  await settled(arrive);
  expect(text()).toBe(SENT);
  forget();
  view.rerender(reader());
  expect(text()).toBe(AMIRI);
  await settled(done);
  expect(text()).toBe(SENT);
  view.unmount();
  expect(listening.size).toBe(0);
});

it('the reader: Amiri’s marks for good when the font can’t be had, and what a screen reader hears is the text as it came', async () => {
  const view = render(<ReaderText data={page as never} settings={{ ...defaultReaderSettings, script: 'uthmani' }} playing={null} />);
  await settled(fail);
  expect([...view.container.querySelector('[data-line]')!.children].map((word) => word.textContent!.trim()).join(' ')).toBe(AMIRI);
  expect(view.container.textContent).toContain(SENT);
});

it('revision, by ayah and by word', async () => {
  const user = userEvent.setup();
  const view = render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><Memorise initialPage={1} backTo="/grow/quran" /></MemoryRouter></QueryClientProvider>);
  const text = () => [...view.container.querySelectorAll('[lang="ar"]')].map((at) => shown(at)).join(' ');
  await user.click(await screen.findByRole('button', { name: 'Reveal all' }));
  expect(text()).toBe(AMIRI);
  await user.click(screen.getByRole('tab', { name: 'By word' }));
  await user.click(screen.getByRole('button', { name: 'Reveal all' }));
  expect(text()).toBe(AMIRI);
  await settled(arrive);
  expect(text()).toBe(SENT);
});

it('an ayah’s own sheet and its words. Copy gives the text as it came', async () => {
  const user = userEvent.setup();
  const copied = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
  const load = (async (path: string) => (path.includes('/words/')
    ? { words: SENT.split(' ').map((arabic, index) => ({ position: index + 1, arabic, meaning: 'word', audio: null })) }
    : { text: 'Meaning', name: 'Preview', source: 'Quran Foundation', language: 'en' })) as never;
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>
    <AyahSheet ayah="1:1" arabic={SENT} language="en" load={load} saved={false} onSave={vi.fn()} bookmarked={false} onBookmark={vi.fn()} onClose={vi.fn()} />
  </MemoryRouter></QueryClientProvider>);
  expect(await screen.findByText(AMIRI)).toBeTruthy();
  await user.click(screen.getByRole('button', { name: /^Copy/ }));
  expect(copied.mock.calls[0]![0]).toContain(SENT);
  await user.click(screen.getByRole('tab', { name: 'Word by word' }));
  for (const word of AMIRI.split(' ')) expect(await screen.findByText(word)).toBeTruthy();
  await settled(arrive);
  for (const word of SENT.split(' ')) expect(screen.getByText(word)).toBeTruthy();
});

it('every stylesheet that names the Mushaf’s font belongs to a screen that brings the font', () => {
  const dir = 'src/routes/quran/';
  const read = (end: string) => Object.fromEntries(readdirSync(dir).filter((file) => file.endsWith(end)).map((file) => [file, readFileSync(dir + file, 'utf8')]));
  const styles = read('.css');
  const code = read('.tsx');
  const declares = Object.keys(styles).filter((file) => /@font-face[^}]*Quran Foundation Hafs/.test(styles[file]!));
  expect(declares).toEqual(['quranFont.css']);
  const used = Object.keys(styles).filter((file) => file !== 'quranFont.css' && styles[file]!.includes('Quran Foundation Hafs'));
  expect(used.length).toBeGreaterThan(2);
  // The main screen for each stylesheet: Memorise.module.css is Memorise.tsx's.
  for (const file of used) expect(code[file.replace('.module.css', '.tsx')], file).toMatch(/import '\.\/(quranFont\.css|ReaderText)'|from '\.\/ReaderText'/);
});
