import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it } from 'vitest';
import { PREVIEW_PAGES } from '../dev/quranPreviewPages';
import { cueFor, wordsOf } from '../../lib/hifdhTest';
import { TestRun, WatchFirst, WordsToWatch } from './HifdhTest';

afterEach(cleanup);
const show = (ui: ReactNode) => render(<MemoryRouter>{ui}</MemoryRouter>);
// An-Nas, as the source gives it (the preview's fixture from Quran.com's public API).
const nas = PREVIEW_PAGES[604]!.filter((v) => v.key.startsWith('114:'));
const ikhlas = PREVIEW_PAGES[604]!.filter((v) => v.key.startsWith('112:'));

it('cues with the first third, never mid-word; a short ayah gets the end of the one before, or the surah', () => {
  expect(cueFor(nas, 4)).toEqual({ shown: Math.round(wordsOf(nas[4]!).length / 3) });
  const short = cueFor(nas, 1);
  expect(wordsOf(nas[1]!).length).toBeLessThanOrEqual(3);
  expect(short.shown).toBe(0);
  expect(short.before).toEqual(wordsOf(nas[0]!).slice(-short.before!.length));
  // Al-Ikhlas 2 is short and has 112:1 before it; a short first ayah in a portion would get the surah's name.
  expect(cueFor(ikhlas, 1).before).toBeTruthy();
  expect(cueFor([ikhlas[1]!], 0)).toEqual({ shown: 0, surah: 'Al-Ikhlas' });
});

it('runs a test: dots until Show, a word marked forgotten, her own answers, then her count and the existing question', async () => {
  show(<TestRun portion="An-Nas 1–6" verses={nas} watchTo="/watch" after={<p>How firm did it feel?</p>} />);
  await userEvent.click(screen.getByRole('button', { name: 'Start' }));
  expect(screen.getByRole('status').textContent).toBe('Ayah 1 of 6 · An-Nas, ayah 1');
  const first = wordsOf(nas[0]!);
  expect(screen.queryByText(first[first.length - 1]!)).toBeNull();
  for (let i = 0; i < 6; i += 1) {
    await userEvent.click(screen.getByRole('button', { name: 'Show' }));
    if (i === 4) {
      expect(screen.getByText('Tap any word you forgot.')).toBeTruthy();
      await userEvent.click(screen.getByRole('button', { name: 'Word 2' }));
      await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
      expect(screen.getByRole('button', { name: 'Word 2' })).toHaveProperty('ariaPressed', 'false');
      await userEvent.click(screen.getByRole('button', { name: 'Word 3' }));
      expect(screen.getByRole('button', { name: 'Word 3, in Words to watch' })).toHaveProperty('ariaPressed', 'true');
      expect(screen.getAllByRole('status')[1]!.textContent).toBe('Added to Words to watchUndo');
    }
    await userEvent.click(screen.getByRole('button', { name: i === 3 || i === 4 ? 'Not yet' : 'I had it' }));
  }
  expect(screen.getByRole('heading', { name: 'You had 4 of 6. 2 to go over again.' })).toBeTruthy();
  expect(screen.getByText('An-Nas, ayah 4')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Words to watch' }).getAttribute('href')).toBe('/watch');
  expect(screen.getByText('How firm did it feel?')).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/%|score|grade/i);
});

it('lists words to watch from the source, says when one came off, and says so when there are none', () => {
  show(<WordsToWatch verses={nas} words={[{ verse_key: '114:5', word_position: 3 }]} memoriseTo={() => '/m'} onKnown={() => undefined}
    told={{ verse_key: '114:2', word_position: 1 }} />);
  const list = screen.getByRole('list', { name: 'Words to watch' });
  // The word on its shade, inside its whole ayah.
  expect(within(list).getByText(wordsOf(nas[4]!)[2]!).tagName).toBe('MARK');
  expect(within(list).getByText(wordsOf(nas[4]!)[2]!).closest('p')!.textContent).toBe(wordsOf(nas[4]!).join(' '));
  expect(within(list).getByRole('link', { name: 'Practise it' }).getAttribute('href')).toBe('/m');
  expect(within(list).queryByText(/Word 3/)).toBeNull();
  expect(screen.getByRole('status').textContent).toBe(`You’ve had ${wordsOf(nas[1]!)[0]} three times. It’s off your list.`);
  cleanup();
  show(<WordsToWatch verses={nas} words={[]} memoriseTo={() => '/m'} onKnown={() => undefined} />);
  expect(screen.getByText('No words to watch.')).toBeTruthy();
  cleanup();
  show(<WatchFirst portion="An-Nas 1–6" verses={nas} words={[{ verse_key: '114:5', word_position: 3 }, { verse_key: '114:4', word_position: 3 }]} testTo="/t" />);
  expect(screen.getByRole('heading', { name: '2 words to watch in An-Nas 1–6' })).toBeTruthy();
});
