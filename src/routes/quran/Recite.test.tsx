import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { ayatIn, portionName, portionOk, recitationLine, type Recitation } from '../../lib/recitations';
import { RecitationPage, ReciteList, ReciteNew } from './Recite';

afterEach(cleanup);
const show = (ui: ReactNode) => render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
const NOW = Date.parse('2026-12-26T12:00:00Z');
const base: Recitation = { id: 'r', mine: false, other: 'Bilal', listener: 'checker', portion: { surah: 67, from: 1, to: 10 }, sent_at: '2026-12-26T10:00:00Z', seconds: 200, status: 'waiting' };

it('names portions from the Mushaf and refuses ones that do not exist', () => {
  expect(portionName({ surah: 67, from: 1, to: 10 })).toBe('Al-Mulk 1 to 10');
  expect(portionName({ surah: 108, from: 2, to: 2 })).toBe('Al-Kawthar 2');
  expect(ayatIn(112)).toBe(4);
  expect(portionOk({ surah: 112, from: 1, to: 4 })).toBe(true);
  expect(portionOk({ surah: 112, from: 1, to: 5 })).toBe(false);
  expect(portionOk({ surah: 112, from: 3, to: 2 })).toBe(false);
  expect(portionOk({ surah: 115, from: 1, to: 1 })).toBe(false);
});

it('says each state in the plan’s words, for her and for the listener', () => {
  expect(recitationLine({ ...base, mine: true, other: 'Abdullah' }, NOW)).toBe('Waiting for Abdullah to listen');
  expect(recitationLine(base, NOW)).toBe('Waiting for you to listen');
  expect(recitationLine({ ...base, mine: true, status: 'withdrawn' }, NOW)).toBe('Not heard. You can send it to someone else');
  expect(recitationLine({ ...base, status: 'removed' }, NOW)).toBe('Recording removed after 30 days');
  expect(recitationLine({ ...base, status: 'deleted' }, NOW)).toBe('Recording deleted');
});

it('lists what waits for her apart from what she sent', () => {
  show(<ReciteList now={NOW} newTo="/new" openTo={(id) => `/r/${id}`} items={[base, { ...base, id: 'm', mine: true, other: 'Abdullah', portion: { surah: 78, from: 1, to: 16 } }]} />);
  expect(screen.getByRole('heading', { name: '1 waiting for you' })).toBeTruthy();
  expect(screen.getByRole('link', { name: /Al-Mulk 1 to 10/ }).getAttribute('href')).toBe('/r/r');
  expect(screen.getByRole('link', { name: /An-Naba 1 to 16.*To Abdullah/ })).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Record a recitation' }).getAttribute('href')).toBe('/new');
});

it('asks who listens before it records, and says when there is no one', async () => {
  show(<ReciteNew listeners={[{ id: 'b', first_name: 'Abdullah', role: 'buddy' }, { id: 'c', first_name: 'Yusuf', role: 'checker', circle: 'Ihsan circle' }]} onSend={vi.fn()} />);
  expect(screen.getByText('Choose who listens first.')).toBeTruthy();
  await userEvent.click(screen.getByRole('radio', { name: /Yusuf/ }));
  expect(screen.queryByText('Choose who listens first.')).toBeNull();
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Surah' }), '112');
  expect(screen.getAllByRole('option', { name: /^\d$/ }).length).toBe(8);
  expect(screen.getByText('Al-Ikhlas 1 to 4')).toBeTruthy();
  cleanup();
  show(<ReciteNew listeners={[]} onSend={vi.fn()} />);
  expect(screen.getByText(/There’s no one to recite to yet/)).toBeTruthy();
});

it('lets a checker rate, a buddy answer by voice only, and never shows the words of the portion', async () => {
  const onAnswer = vi.fn(async () => undefined);
  show(<RecitationPage now={NOW} item={base} src="x" readerTo="/read" onAnswer={onAnswer} />);
  expect(screen.getByRole('link', { name: 'Follow along in the reader' }).getAttribute('href')).toMatch(/^\/read\?page=\d+&ayah=67%3A1$/);
  expect(screen.getByRole('button', { name: 'Send rating' })).toHaveProperty('disabled', true);
  await userEvent.click(screen.getByRole('radio', { name: 'Manageable' }));
  await userEvent.type(screen.getByRole('textbox'), 'Go over ayah 9');
  await userEvent.click(screen.getByRole('button', { name: 'Send rating' }));
  expect(onAnswer).toHaveBeenCalledWith({ rating: 2, feedback: 'Go over ayah 9' });
  expect(screen.getByRole('status').textContent).toBe('Sent. Bilal will see it.');
  cleanup();
  show(<RecitationPage now={NOW} item={{ ...base, listener: 'buddy' }} src="x" readerTo="/read" onAnswer={onAnswer} />);
  expect(screen.queryByRole('button', { name: 'Send rating' })).toBeNull();
  expect(screen.getByText('Answer with your voice, up to 2 minutes.')).toBeTruthy();
});

it('keeps the written answer once the recording is removed, and offers sending it again when not heard', () => {
  show(<RecitationPage now={NOW} src={null} readerTo="/read" againTo="/new"
    item={{ ...base, mine: true, other: 'Yusuf', status: 'removed', answer: { rating: 3, feedback: 'Well done.', seconds: 30, at: base.sent_at } }} />);
  expect(screen.getAllByText('Recording removed after 30 days').length).toBeGreaterThan(0);
  expect(screen.getByText('Strong · passed')).toBeTruthy();
  expect(screen.getByText('Well done.')).toBeTruthy();
  expect(screen.getByText('Voice answer removed after 30 days')).toBeTruthy();
  expect(screen.queryByRole('button', { name: /play/i })).toBeNull();
  cleanup();
  show(<RecitationPage now={NOW} src={null} readerTo="/read" againTo="/new" item={{ ...base, mine: true, status: 'withdrawn' }} />);
  expect(screen.getByRole('link', { name: 'Record it for someone else' }).getAttribute('href')).toBe('/new');
});
