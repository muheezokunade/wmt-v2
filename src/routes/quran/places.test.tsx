import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HifdhLog } from '../../lib/quran';
import { saveWithPlace } from '../../lib/memorisePlaces';
import { LogMemorisation, QuranPersonal } from './Personal';
import { QuranRevision } from './Revision';
import { MemorisedRow } from './Places';

const progress = {
  today: '2027-01-12', start_page: 1, page: 10, month_pages: 9, monthly_goal: 60, today_pages: 0,
  focus: 'Al-Mulk', unit: 'ayat', target: 30, memorised: 30, streak: 1,
};
const log = (over: Partial<HifdhLog>): HifdhLog => ({ id: 'a', day: '2027-01-05', portion: 'Al-Mulk 1-30', units: 30, unit: 'ayat', firmness: 3, revises: null, ...over });

afterEach(() => { cleanup(); vi.unstubAllEnvs(); localStorage.clear(); });

describe('MEMORISE-PLACES switched off (as in production)', () => {
  it('the form, the Qur’an tab and Revision are exactly as before', async () => {
    const user = userEvent.setup();
    const save = vi.fn(async () => undefined);
    render(<MemoryRouter><QuranPersonal save={save} revisionTo="/r" progress={progress} logs={[log({})]} /></MemoryRouter>);
    expect(screen.queryByText('By surah and juz')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Log progress' }));
    expect(document.querySelector('[data-places]')).toBeNull();
    cleanup();
    render(<MemoryRouter><QuranRevision progress={progress} user="me" save={save} logs={[log({})]} /></MemoryRouter>);
    expect(document.querySelector('[data-place-question]')).toBeNull();
  });
});

describe('MEMORISE-PLACES switched on', () => {
  beforeEach(() => { vi.stubEnv('VITE_MEMORISE_PLACES', 'true'); });

  it('the portion’s words suggest a place, but nothing is filled in or saved until they tap Use', async () => {
    const user = userEvent.setup();
    const save = vi.fn(async () => undefined);
    render(<MemoryRouter><LogMemorisation progress={progress} save={save} /></MemoryRouter>);
    await user.type(screen.getByLabelText('Portion memorised'), 'Al-Mulk 1-30');
    expect(screen.getByText('Surah Al-Mulk, verses 1 to 30?')).toBeTruthy();
    expect((screen.getByLabelText('From: surah') as HTMLSelectElement).value).toBe('');
    await user.type(screen.getByLabelText('Amount in ayat'), '30');
    await user.click(screen.getByRole('button', { name: 'Save memorisation' }));
    expect(save).toHaveBeenCalledTimes(1); // the portion only: no place was chosen
    expect((save.mock.calls[0] as unknown[])[0]).toBe('log_quran_hifdh');
  });

  it('after Use, saving sends the portion and then its place', async () => {
    const user = userEvent.setup();
    const save = vi.fn(async () => undefined);
    render(<MemoryRouter><LogMemorisation progress={progress} save={save} /></MemoryRouter>);
    await user.type(screen.getByLabelText('Portion memorised'), 'Al-Mulk 1-30');
    await user.click(screen.getByRole('button', { name: 'Use' }));
    expect((screen.getByLabelText('From: surah') as HTMLSelectElement).value).toBe('67');
    expect((screen.getByLabelText('To: verse') as HTMLInputElement).value).toBe('30');
    await user.type(screen.getByLabelText('Amount in ayat'), '30');
    await user.click(screen.getByRole('button', { name: 'Save memorisation' }));
    expect(save.mock.calls.map((c) => (c as unknown[])[0])).toEqual(['log_quran_hifdh', 'set_quran_hifdh_place']);
    const id = (save.mock.calls[0] as unknown[])[1] as { p_id: string };
    expect((save.mock.calls[1] as unknown[])[1]).toEqual({ p_id: id.p_id, p_first: '67:1', p_last: '67:30' });
  });

  it('if the place doesn’t save (offline after the portion did), the portion stays saved and they aren’t told it all failed', async () => {
    const user = userEvent.setup();
    const save = vi.fn(async (name: string) => { if (name === 'set_quran_hifdh_place') throw new TypeError('Failed to fetch'); });
    render(<MemoryRouter><LogMemorisation progress={progress} save={save} /></MemoryRouter>);
    await user.type(screen.getByLabelText('Portion memorised'), 'Al-Mulk 1-30');
    await user.click(screen.getByRole('button', { name: 'Use' }));
    await user.type(screen.getByLabelText('Amount in ayat'), '30');
    await user.click(screen.getByRole('button', { name: 'Save memorisation' }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('Saved.')).toBeTruthy();
    expect(screen.getByText('Saved. The surah and verses didn’t save, so we’ll ask for them again on Revision.')).toBeTruthy();
  });

  it('saveWithPlace: a portion that fails to save fails as before; a place that fails leaves the portion saved', async () => {
    const down = vi.fn(async () => { throw new Error('offline'); });
    await expect(saveWithPlace(down, { p_id: 'x' }, { first: '67:1', last: '67:30' })).rejects.toThrow('offline');
    expect(down).toHaveBeenCalledTimes(1);
    const halfway = vi.fn(async (name: string) => { if (name !== 'log_quran_hifdh') throw new Error('offline'); });
    await expect(saveWithPlace(halfway, { p_id: 'x' }, { first: '67:1', last: '67:30' })).resolves.toBe(false);
    await expect(saveWithPlace(halfway, { p_id: 'x' }, null)).resolves.toBeNull();
  });

  it('From after To is said plainly and not sent', async () => {
    const user = userEvent.setup();
    const save = vi.fn(async () => undefined);
    render(<MemoryRouter><LogMemorisation progress={progress} save={save} /></MemoryRouter>);
    await user.selectOptions(screen.getByLabelText('From: surah'), '67');
    await user.clear(screen.getByLabelText('From: verse'));
    await user.type(screen.getByLabelText('From: verse'), '20');
    await user.selectOptions(screen.getByLabelText('To: surah'), '67');
    await user.clear(screen.getByLabelText('To: verse'));
    await user.type(screen.getByLabelText('To: verse'), '5');
    expect(screen.getByRole('alert').textContent).toMatch(/comes after/);
    await user.type(screen.getByLabelText('Portion memorised'), 'Al-Mulk');
    await user.type(screen.getByLabelText('Amount in ayat'), '5');
    await user.click(screen.getByRole('button', { name: 'Save memorisation' }));
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('Revision asks once about an old portion it can read; Yes saves exactly that place', async () => {
    const user = userEvent.setup();
    const save = vi.fn(async () => undefined);
    render(<MemoryRouter><QuranRevision progress={progress} user="me" save={save} logs={[log({}), log({ id: 'r', revises: 'a', day: '2027-01-06', firmness: 4 })]} /></MemoryRouter>);
    const asks = document.querySelectorAll('[data-place-question]');
    expect(asks).toHaveLength(1); // the revision shares its portion's place: no second question
    const box = within(asks[0] as HTMLElement);
    expect(box.getByText(/Is this/).textContent).toBe('Is this Surah Al-Mulk, verses 1 to 30?');
    await user.click(box.getByRole('button', { name: 'Yes' }));
    expect(save).toHaveBeenCalledWith('set_quran_hifdh_place', { p_id: 'a', p_first: '67:1', p_last: '67:30' });
  });

  it('an old portion it can’t read is never guessed: it offers to add the place', () => {
    render(<MemoryRouter><QuranRevision progress={progress} user="me" save={vi.fn()} logs={[log({ portion: 'The first half' })]} /></MemoryRouter>);
    expect(screen.getByText('Which surah and verses is “The first half”?')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add them' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Yes' })).toBeNull();
  });

  it('Not now hides the question for that portion on this device, and a placed portion is never asked about', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<MemoryRouter><QuranRevision progress={progress} user="me" save={vi.fn()} logs={[log({})]} /></MemoryRouter>);
    await user.click(screen.getByRole('button', { name: 'Not now' }));
    expect(document.querySelector('[data-place-question]')).toBeNull();
    unmount();
    render(<MemoryRouter><QuranRevision progress={progress} user="me" save={vi.fn()} logs={[log({}), log({ id: 'b', first_ayah: '78:1', last_ayah: '78:40', portion: 'An-Naba' })]} /></MemoryRouter>);
    expect(document.querySelector('[data-place-question]')).toBeNull();
  });

  it('the Qur’an tab gains one row: each ayah counted once, from placed portions only', () => {
    render(<MemoryRouter><MemorisedRow to="/m" logs={[
      log({ first_ayah: '67:1', last_ayah: '67:30' }), log({ id: 'b', first_ayah: '67:1', last_ayah: '67:30' }),
      log({ id: 'c' }), log({ id: 'r', revises: 'a', first_ayah: null }),
    ]} /></MemoryRouter>);
    expect(screen.getByRole('link', { name: /By surah and juz.*30 verses, counted once/ }).getAttribute('href')).toBe('/m');
  });
});
