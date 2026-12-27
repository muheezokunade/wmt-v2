// PRAYERS-APART (Reviewer, #830 27 Dec c666): the words on the website, Terms and Welcome change from the start date only.
// With no date set, or before it, every page reads exactly as it did.
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderApp } from '../../test/renderApp';
import { Component as Terms } from '../public/Terms';

vi.mock('../../lib/publicEvents', () => ({ useUpcoming: () => [] }));
const signedOut = { auth: { status: 'signed-out' as const, user: null } };
const at = (iso: string) => vi.useFakeTimers({ toFake: ['Date'], now: new Date(iso) });
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

const OLD = {
  '/about': 'Each member picks small daily actions and ticks them off around the five prayers. A day counts at 80% by 11pm.',
  '/how-it-works': /Tick them off around your prayers\. Aim for at least 80% by 11pm\./,
  '/rules': /A day counts when you tick off at least 80% of that day’s actions by 11pm\./,
} as const;
const NEW = {
  '/about': /A day counts when all five prayers are ticked and at least 80% of your own actions by 11pm\./,
  '/how-it-works': /Your five prayers come first: tick each one after you pray it\./,
  '/rules': /A day counts when you tick all five daily prayers that are due and at least 80% of your own actions by 11pm\./,
} as const;
type Path = keyof typeof OLD;
const text = (path: Path) => document.body.textContent!.replace(/\s+/g, ' ');

describe('PRAYERS-APART: the website', () => {
  for (const path of Object.keys(OLD) as Path[]) {
    it(`${path}: as before with no date, and the day before the date; the new words from the date`, async () => {
      for (const [from, now, words, gone] of [
        ['', '2027-03-01T12:00:00Z', OLD[path], NEW[path]],
        ['2027-01-01', '2026-12-31T12:00:00Z', OLD[path], NEW[path]],
        ['2027-01-01', '2027-01-01T06:00:00Z', NEW[path], OLD[path]],
      ] as const) {
        vi.stubEnv('VITE_PRAYERS_APART_FROM', from);
        at(now);
        const view = renderApp(path, signedOut);
        await screen.findAllByRole('heading', { level: 1 });
        expect(text(path), `${from || 'no date'} at ${now}`).toMatch(words);
        expect(text(path)).not.toMatch(gone);
        view.unmount();
        vi.useRealTimers();
      }
    });
  }

  it('Our rules: from the date, a prayer left unticked misses the day, and the prayers aren’t part of the 80%', async () => {
    vi.stubEnv('VITE_PRAYERS_APART_FROM', '2027-01-01');
    at('2027-01-02T12:00:00Z');
    renderApp('/rules', signedOut);
    await screen.findAllByRole('heading', { level: 1 });
    expect(text('/rules')).toMatch(/The prayers aren’t part of the 80%: they stand on their own\./);
    expect(text('/rules')).toMatch(/Leave a prayer or a MUST unticked and the day is missed\./);
  });
});

describe('PRAYERS-APART: Terms', () => {
  it('as before with no date; from the date, the prayers and own tasks, and the date it was updated', () => {
    vi.stubEnv('VITE_PRAYERS_APART_FROM', '');
    const before = render(<MemoryRouter><Terms /></MemoryRouter>);
    expect(screen.getByText('Last updated 26 December 2026.')).toBeTruthy();
    expect(document.body.textContent).toMatch(/complete your group's daily standard \(80% for WMT\) of that day's tasks/);
    before.unmount();
    vi.stubEnv('VITE_PRAYERS_APART_FROM', '2027-01-01');
    at('2027-01-01T08:00:00Z');
    render(<MemoryRouter><Terms /></MemoryRouter>);
    const all = document.body.textContent!.replace(/\s+/g, ' ');
    expect(screen.getByText('Last updated 1 January 2027.')).toBeTruthy();
    expect(all).toMatch(/you have ticked all five daily prayers that are due that day and completed your group's daily standard \(80% for WMT\) of your own tasks\./);
    expect(all).toMatch(/Leaving a due prayer unticked, or missing a task you marked as MUST, makes it a missed day\./);
    expect(all).not.toMatch(/of that day's tasks by its closing time/);
  });
});
