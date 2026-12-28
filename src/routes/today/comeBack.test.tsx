import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { ComeBack } from './ComeBack';
import type { ComeBackInfo } from '../../lib/today';

const info: ComeBackInfo = { state: 'waiting', missed: '2027-01-13', waiting: 12, kept: 0, kept_days: [], yesterday: true,
  start: { id: 't1', title: 'Read 2 pages', why: 'I want my children to grow up seeing me read.' } };
const note = { text: 'You missed yesterday. Send your voice note by 9:00am tomorrow.', label: 'Send voice note', to: '/today/item/i1' };
const card = (props: Partial<Parameters<typeof ComeBack>[0]> = {}) => render(
  <MemoryRouter><ComeBack info={info} today="2027-01-14" standard={80} small={false} note={note} see="2027-01-13" sleptOff={null} buddy="Abdullah" {...props} /></MemoryRouter>,
);

describe('COME-BACK: the card on Today', () => {
  it('the day after: the way back, "Start with one" with their own reason, the deadline and its buttons', () => {
    card();
    expect(screen.getByRole('heading', { name: 'Yesterday was missed. Today is yours.' })).toBeTruthy();
    expect(screen.getByText('Start with one')).toBeTruthy();
    expect(screen.getByText('You wrote: “I want my children to grow up seeing me read.”')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Send voice note' }).getAttribute('href')).toBe('/today/item/i1');
    expect(screen.getByText(note.text)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'See what happened' })).toBeTruthy();
    expect(screen.getByRole('list', { name: 'Day 1 of 3' })).toBeTruthy();
  });
  it('no reason written: no line; no buddy: no message button', () => {
    card({ info: { ...info, start: { id: 't1', title: 'Read 2 pages', why: null } } as ComeBackInfo, buddy: null });
    expect(screen.queryByText(/You wrote/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Message/ })).toBeNull();
  });
  it('"Message" opens a kind line they can change, and nothing is sent until they send it', () => {
    const share = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { share });
    card();
    fireEvent.click(screen.getByRole('button', { name: 'Message Abdullah' }));
    expect(share).not.toHaveBeenCalled();
    const box = screen.getByRole('textbox') as HTMLTextAreaElement;
    expect(box.value).toMatch(/^Assalamu alaykum Abdullah/);
    fireEvent.change(box, { target: { value: 'My own words' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(share).toHaveBeenCalledWith({ text: 'My own words' });
  });
  it('the small card after a first tick keeps the deadline and its button while something is owed', () => {
    card({ small: true });
    expect(screen.getByText('Day 1 of 3 · your 12-day streak is waiting')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Send voice note' })).toBeTruthy();
    expect(screen.queryByText('Start with one')).toBeNull();
  });
  it('back: one line of good news, nothing to do', () => {
    card({ info: { state: 'back', missed: '2027-01-13', streak: 15 }, note: null, see: null });
    expect(screen.getByRole('heading', { name: 'Your streak is back: 15 days' })).toBeTruthy();
    expect(screen.queryAllByRole('link')).toHaveLength(0);
  });
  it('the start action shows only on the first day of the three', () => {
    card({ info: { ...info, kept: 1, kept_days: ['2027-01-14'], yesterday: false } as ComeBackInfo });
    expect(screen.queryByText('Start with one')).toBeNull();
  });
});
